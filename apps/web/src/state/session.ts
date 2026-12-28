import type { WorldSettings } from '@genesis/protocol';
import { type LayerId, WorldView } from '@genesis/renderer';
import { EngineClient } from '../engine/client';
import { type Save, SaveStore } from '../saves/store';
import { toLink } from './link';
import { type Cell, notify, SPEEDS, useStore } from './store';

const set = useStore.setState;
const get = useStore.getState;

/**
 * Connects the engine, the map and the store, and carries out what a person
 * asks for. Components call these methods and never touch the parts directly.
 */
export class Session {
  readonly saves = new SaveStore();
  #engine: EngineClient;
  #view: WorldView | null = null;
  #host: HTMLElement | null = null;
  #pendingCamera: Save['camera'] | null = null;
  #still: boolean;
  #reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

  constructor(options: { still: boolean }) {
    this.#still = options.still;
    this.#engine = new EngineClient({
      onProgress: (stage, fraction) => {
        const { building } = get();
        if (building) set({ building: { ...building, stage, fraction } });
      },
      onWorld: (world, frame, snapshotRejected) => {
        set({ world, frame, building: null, failure: null, selection: null });
        this.#view?.setWorld(world, frame);
        if (this.#pendingCamera) {
          const { x, y, scale } = this.#pendingCamera;
          this.#view?.camera?.moveTo(x, y, scale);
          this.#pendingCamera = null;
        }
        this.#applySpeed();
        if (snapshotRejected) {
          notify(`The world was rebuilt from its beginning, because ${snapshotRejected}.`);
        }
      },
      onFrame: (frame) => {
        set({ frame });
        this.#view?.setFrame(frame);
      },
      onFailure: (failure) => set({ failure, building: null }),
    });
  }

  /** Puts the map into the page. Returns a function that takes it out again. */
  attach(host: HTMLElement): () => void {
    this.#host = host;
    let current = true;
    const events = {
      onPick: (cell: Cell | null) => void this.select(cell),
      onCamera: (camera: { scale: number }) => {
        if (Math.abs(get().scale - camera.scale) > camera.scale * 0.01)
          set({ scale: camera.scale });
      },
      onLost: () =>
        set({ failure: 'The graphics card stopped responding. Reload the page to continue.' }),
    };
    WorldView.create(host, events).then(
      (view) => {
        if (!current) {
          view.destroy();
          return;
        }
        this.#view = view;
        const { world, frame, layer, clouds } = get();
        view.setOptions({ still: this.#still || this.#reducedMotion, clouds });
        view.setLayer(layer);
        if (world && frame) view.setWorld(world, frame);
      },
      () => set({ failure: 'This browser cannot draw the map. Genesis needs WebGL 2.' }),
    );
    return () => {
      current = false;
      this.#view?.destroy();
      this.#view = null;
      this.#host = null;
    };
  }

  destroy(): void {
    this.#engine.destroy();
  }

  open(settings: WorldSettings, from: Save | null = null): void {
    this.#pendingCamera = from?.camera ?? null;
    set({ building: { stage: 'plates', fraction: 0, settings }, failure: null, dialog: null });
    history.replaceState(null, '', `#${toLink(settings)}`);
    this.#engine.setSpeed(0);
    this.#engine.generate(settings, from?.snapshot ?? null);
  }

  setLayer(layer: LayerId): void {
    set({ layer });
    this.#view?.setLayer(layer);
  }

  setClouds(clouds: boolean): void {
    set({ clouds });
    this.#view?.setOptions({ clouds });
  }

  setPlaying(playing: boolean): void {
    set({ playing });
    this.#applySpeed();
  }

  setSpeed(speed: number): void {
    set({ speed, playing: true });
    this.#applySpeed();
  }

  #applySpeed(): void {
    const { playing, speed } = get();
    this.#engine.setSpeed(playing && !this.#still ? (SPEEDS[speed]?.days ?? 0) : 0);
  }

  setClimate(warmth: number, rainfall: number): void {
    const { frame } = get();
    if (frame) set({ frame: { ...frame, warmth, rainfall } });
    this.#engine.setClimate(warmth, rainfall);
  }

  async select(cell: Cell | null): Promise<void> {
    const { world } = get();
    if (!cell || !world) {
      set({ selection: null });
      this.#view?.mark(null);
      return;
    }
    set({ selection: { ...cell, route: null } });
    this.#view?.mark(cell);
    const index = cell.y * world.width + cell.x;
    if (world.biome[index] === 0) return;
    const route = await this.#engine.downstream(index).catch(() => null);
    const { selection } = get();
    // Another place may have been picked while waiting.
    if (selection?.x !== cell.x || selection.y !== cell.y || get().world !== world) return;
    set({ selection: { ...cell, route } });
    this.#view?.mark(cell, route);
  }

  zoom(factor: number): void {
    this.#view?.camera?.zoomBy(factor);
  }

  fit(): void {
    this.#view?.camera?.fit();
  }

  focusMap(): void {
    this.#host?.focus();
  }

  async save(): Promise<void> {
    const { world, frame } = get();
    const camera = this.#view?.camera;
    if (!world || !frame || !camera) return;
    try {
      const snapshot = await this.#engine.snapshot();
      const picture = await this.#view?.capture();
      await this.saves.put({
        id: crypto.randomUUID(),
        savedAt: Date.now(),
        tick: frame.tick,
        settings: world.settings,
        snapshot,
        camera: { x: camera.x, y: camera.y, scale: camera.scale },
        thumbnail: picture ? await shrink(picture, 480) : null,
      });
      notify('World saved in this browser.');
    } catch {
      notify('The world could not be saved. This browser may be blocking storage.');
    }
  }

  async share(): Promise<void> {
    try {
      await navigator.clipboard.writeText(location.href);
      notify('Link copied. It opens the same world at its beginning.');
    } catch {
      notify('Copy the address of this page to share this world.');
    }
  }

  async downloadPicture(): Promise<void> {
    const { world } = get();
    const picture = await this.#view?.capture();
    if (!world || !picture) return;
    const link = document.createElement('a');
    link.href = URL.createObjectURL(picture);
    link.download = `genesis-${world.settings.seed.replace(/[^\p{L}\p{N}]+/gu, '-')}.png`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
  }
}

async function shrink(picture: Blob, width: number): Promise<Blob> {
  const bitmap = await createImageBitmap(picture);
  const height = Math.round((width * bitmap.height) / bitmap.width);
  const canvas = new OffscreenCanvas(width, height);
  canvas.getContext('2d')?.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  return canvas.convertToBlob({ type: 'image/webp', quality: 0.8 });
}
