// Builds uniform uploads without `eval`, so strict security policies can stay on.
import 'pixi.js/unsafe-eval';
import type { Frame, WorldData } from '@genesis/protocol';
import {
  BufferImageSource,
  BufferUsage,
  Container,
  Geometry,
  Buffer as GpuBuffer,
  Graphics,
  Mesh,
  MeshGeometry,
  Shader,
  UniformGroup,
  WebGLRenderer,
} from 'pixi.js';
import { Camera, type Point } from './camera';
import { CameraInput } from './input';
import { BIOME_COLOURS, GROUND, LAYERS, type LayerId, plateColour } from './layers';
import { QualityGovernor } from './quality';
import { buildRibbons, RIVER_FRAGMENT, RIVER_STRIDE, RIVER_VERTEX, type Ribbon } from './rivers';
import { softenBorders } from './terrain/ground';
import { TERRAIN_FRAGMENT, TERRAIN_VERTEX } from './terrain/shader';

const AMBER = 0xf0b35a;
const LAYER_FADE_SECONDS = 0.35;
/** How quickly drawn weather catches up with the simulation, per second. */
const WEATHER_RATE = 7;

export interface WorldViewEvents {
  /** The person picked a cell, or picked nothing (open space beyond the map). */
  onPick(cell: { x: number; y: number } | null): void;
  /** The camera moved. Called at most once per frame. */
  onCamera(camera: Camera): void;
  /** The graphics context was lost and cannot be recovered in place. */
  onLost(): void;
}

export interface WorldViewOptions {
  clouds: boolean;
  /** Stops all ambient movement, for screenshots and reduced motion. */
  still: boolean;
}

/** Everything that belongs to one world and is thrown away with it. */
interface Scene {
  world: WorldData;
  camera: Camera;
  sources: BufferImageSource[];
  weather: BufferImageSource;
  weatherNow: Float32Array;
  weatherTarget: Uint8Array;
  climate: BufferImageSource;
  root: Container;
  highlight: Mesh<Geometry, Shader> | null;
}

/**
 * The map: a canvas that draws a world and lets a person move around it.
 *
 * It runs its own frame loop, separate from React. The interface talks to it
 * only through the methods below and the events above.
 */
export class WorldView {
  #renderer: WebGLRenderer;
  #input: CameraInput;
  #scene: Scene | null = null;
  #marker = new Graphics();
  #marked: Point | null = null;
  #quality = new QualityGovernor();
  #resize: ResizeObserver;
  #frame = 0;
  #last = 0;
  #seconds = 0;
  #options: WorldViewOptions = { clouds: true, still: false };
  #layerFrom = 0;
  #layerTo = 0;
  #layerMix = 1;
  #cameraKey = '';

  #uniforms = new UniformGroup({
    uWorld: { value: new Float32Array(2), type: 'vec2<f32>' },
    uCentre: { value: new Float32Array(2), type: 'vec2<f32>' },
    uHalfView: { value: new Float32Array(2), type: 'vec2<f32>' },
    uPixel: { value: 1, type: 'f32' },
    uTime: { value: 0, type: 'f32' },
    uClouds: { value: 1, type: 'f32' },
    uLayerFrom: { value: 0, type: 'f32' },
    uLayerTo: { value: 0, type: 'f32' },
    uLayerMix: { value: 1, type: 'f32' },
    uNatural: { value: 1, type: 'f32' },
  });

  private constructor(
    renderer: WebGLRenderer,
    readonly host: HTMLElement,
    readonly events: WorldViewEvents,
  ) {
    this.#renderer = renderer;
    host.append(renderer.canvas);
    this.#input = new CameraInput(host, () => this.#scene?.camera ?? null, {
      onTap: (point) => events.onPick(this.#cellAt(point)),
    });
    this.#marker.circle(0, 0, 15).fill({ color: AMBER, alpha: 0.14 });
    this.#marker.circle(0, 0, 8).stroke({ color: AMBER, width: 1.75 });
    this.#marker.circle(0, 0, 2.25).fill(AMBER);
    this.#marker.visible = false;

    this.#resize = new ResizeObserver(() => this.#fitCanvas());
    this.#resize.observe(host);
    renderer.canvas.addEventListener('webglcontextlost', () => events.onLost());
    this.#fitCanvas();
    this.#frame = requestAnimationFrame(this.#tick);
  }

  static async create(host: HTMLElement, events: WorldViewEvents): Promise<WorldView> {
    const renderer = new WebGLRenderer();
    await renderer.init({
      background: 0x080c11,
      antialias: false,
      // Lets screenshots read the canvas after a frame is finished.
      preserveDrawingBuffer: true,
      powerPreference: 'high-performance',
      width: 1,
      height: 1,
    });
    return new WorldView(renderer, host, events);
  }

  destroy(): void {
    cancelAnimationFrame(this.#frame);
    this.#resize.disconnect();
    this.#input.destroy();
    this.#clearScene();
    this.#marker.destroy();
    this.#renderer.canvas.remove();
    this.#renderer.destroy();
  }

  get camera(): Camera | null {
    return this.#scene?.camera ?? null;
  }

  setOptions(options: Partial<WorldViewOptions>): void {
    this.#options = { ...this.#options, ...options };
    if (this.#scene) this.#scene.camera.reducedMotion = this.#options.still;
  }

  setLayer(id: LayerId): void {
    const index = LAYERS.findIndex((layer) => layer.id === id);
    if (index < 0 || index === this.#layerTo) return;
    this.#layerFrom = this.#layerMix > 0.5 ? this.#layerTo : this.#layerFrom;
    this.#layerTo = index;
    this.#layerMix = this.#options.still ? 1 : 0;
  }

  /** Replaces the world on screen. */
  setWorld(world: WorldData, frame: Frame): void {
    this.#clearScene();
    const { width, height } = world;
    const cells = width * height;

    const ground = new Uint8Array(cells * 4);
    const biomes = new Uint8Array(cells * 4);
    const plates = new Uint8Array(cells * 4);
    for (let i = 0; i < cells; i++) {
      const biome = world.biome[i] ?? 0;
      const natural = GROUND[biome] ?? { colour: [0, 0, 0] as const, trees: 0 };
      ground.set(natural.colour, i * 4);
      ground[i * 4 + 3] = natural.trees * 255;
      biomes.set(BIOME_COLOURS[biome] ?? [0, 0, 0], i * 4);
      biomes[i * 4 + 3] = 255;
      plates.set(plateColour(world.plate[i] ?? 0), i * 4);
      plates[i * 4 + 3] = 255;
    }

    softenBorders(ground, world.biome, width, height);

    const texture = (resource: Uint8Array | Uint16Array, w = width, h = height) =>
      new BufferImageSource({
        resource,
        width: w,
        height: h,
        format: resource instanceof Uint16Array ? 'rgba16float' : 'rgba8unorm',
        alphaMode: 'no-premultiply-alpha',
        scaleMode: 'linear',
        addressMode: 'clamp-to-edge',
        autoGenerateMipmaps: false,
      });
    const climate = texture(world.climate);
    const weather = texture(frame.weather.slice(), frame.regionsWide, frame.regionsHigh);
    const sources = {
      uTerrain: texture(world.terrain),
      uClimate: climate,
      uGround: texture(ground),
      uBiomes: texture(biomes),
      uPlates: texture(plates),
      uWeather: weather,
    };

    const root = new Container();
    const screen = new MeshGeometry({
      positions: new Float32Array([-1, -1, 1, -1, 1, 1, -1, 1]),
      uvs: new Float32Array(8),
      indices: new Uint32Array([0, 1, 2, 0, 2, 3]),
    });
    root.addChild(
      new Mesh({
        geometry: screen,
        shader: Shader.from({
          gl: { vertex: TERRAIN_VERTEX, fragment: TERRAIN_FRAGMENT, name: 'terrain' },
          resources: { ...sources, view: this.#uniforms },
        }),
      }),
    );

    const camera = new Camera(width, height);
    camera.reducedMotion = this.#options.still;
    camera.resize(this.#viewport());
    camera.fit();
    // A wide map in a tall window would be a thin strip. Start closer there.
    const { width: across, height: down } = camera.viewport;
    if (down > across) camera.moveTo(camera.x, camera.y, (down * 0.55) / height);

    this.#scene = {
      world,
      camera,
      climate,
      weather,
      weatherNow: Float32Array.from(frame.weather),
      weatherTarget: frame.weather,
      sources: Object.values(sources),
      root,
      highlight: null,
    };
    root.addChild(this.#ribbonMesh(buildRibbons(world.riverPoints, world.riverLengths), false));
    root.addChild(this.#marker);
    this.mark(null);
    this.#uniforms.uniforms.uWorld = new Float32Array([width, height]);
    this.#cameraKey = '';
  }

  setFrame(frame: Frame): void {
    if (this.#scene) this.#scene.weatherTarget = frame.weather;
  }

  /** Marks a cell, and optionally the route its water takes to the sea. */
  mark(cell: Point | null, route: Float32Array | null = null): void {
    const scene = this.#scene;
    if (!scene) return;
    this.#marked = cell ? { x: cell.x + 0.5, y: cell.y + 0.5 } : null;
    if (scene.highlight) {
      scene.highlight.destroy();
      scene.highlight = null;
    }
    const count = route ? route.length / 2 : 0;
    if (!cell || !route || count < 2) return;

    const points = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      points.set(route.subarray(i * 2, i * 2 + 2), i * 3);
    }
    // Start at the marker rather than at the edge of its cell.
    points.set([cell.x + 0.5, cell.y + 0.5], 0);
    const ribbon = buildRibbons(points, new Uint32Array([count]));
    scene.highlight = this.#ribbonMesh(ribbon, true);
    scene.root.addChildAt(scene.highlight, 2);
  }

  /** Draws one frame now and returns it as a PNG. */
  async capture(): Promise<Blob> {
    this.#draw();
    return new Promise((resolve, reject) => {
      const done = (blob: Blob | null) =>
        blob ? resolve(blob) : reject(new Error('The picture could not be made'));
      (this.#renderer.canvas as HTMLCanvasElement).toBlob(done, 'image/png');
    });
  }

  #ribbonMesh(ribbon: Ribbon, highlight: boolean): Mesh<Geometry, Shader> {
    const scene = this.#scene;
    if (!scene) throw new Error('Ribbons need a world');
    const buffer = new GpuBuffer({
      data: ribbon.vertices,
      usage: BufferUsage.VERTEX | BufferUsage.COPY_DST,
    });
    const attribute = (format: 'float32' | 'float32x2', position: number) => ({
      buffer,
      format,
      stride: RIVER_STRIDE * 4,
      offset: position * 4,
    });
    const geometry = new Geometry({
      attributes: {
        aPosition: attribute('float32x2', 0),
        aNormal: attribute('float32x2', 2),
        aSide: attribute('float32', 4),
        aDischarge: attribute('float32', 5),
        aDistance: attribute('float32', 6),
      },
      indexBuffer: ribbon.indices,
    });
    return new Mesh({
      geometry,
      shader: Shader.from({
        gl: { vertex: RIVER_VERTEX, fragment: RIVER_FRAGMENT, name: 'rivers' },
        resources: {
          uClimate: scene.climate,
          uWeather: scene.weather,
          view: this.#uniforms,
          ribbon: { uHighlight: { value: highlight ? 1 : 0, type: 'f32' } },
        },
      }),
    });
  }

  #clearScene(): void {
    const scene = this.#scene;
    if (!scene) return;
    scene.root.removeChild(this.#marker);
    for (const child of scene.root.children) {
      if (child instanceof Mesh) child.geometry.destroy(true);
    }
    scene.root.destroy({ children: true });
    for (const source of scene.sources) source.destroy();
    this.#scene = null;
  }

  #viewport() {
    const { clientWidth, clientHeight } = this.host;
    return { width: Math.max(1, clientWidth), height: Math.max(1, clientHeight) };
  }

  #fitCanvas(): void {
    const { width, height } = this.#viewport();
    const sharpness = Math.min(window.devicePixelRatio || 1, 2) * this.#quality.renderScale;
    this.#renderer.resize(width, height, sharpness);
    this.#renderer.canvas.style.width = '100%';
    this.#renderer.canvas.style.height = '100%';
    this.#scene?.camera.resize({ width, height });
  }

  #cellAt(point: Point): { x: number; y: number } | null {
    const scene = this.#scene;
    if (!scene) return null;
    const world = scene.camera.toWorld(point);
    const cell = { x: Math.floor(world.x), y: Math.floor(world.y) };
    const inside =
      cell.x >= 0 && cell.y >= 0 && cell.x < scene.world.width && cell.y < scene.world.height;
    return inside ? cell : null;
  }

  #tick = (time: number): void => {
    this.#frame = requestAnimationFrame(this.#tick);
    const elapsed = this.#last ? time - this.#last : 16;
    this.#last = time;
    const scene = this.#scene;
    if (!scene) return;

    const seconds = Math.min(elapsed / 1000, 0.1);
    if (!this.#options.still) {
      this.#seconds += seconds;
      if (this.#quality.record(elapsed)) this.#fitCanvas();
    }
    this.#input.update(seconds);
    scene.camera.update(seconds);
    this.#layerMix = Math.min(1, this.#layerMix + seconds / LAYER_FADE_SECONDS);
    this.#blendWeather(scene, this.#options.still ? 1 : 1 - Math.exp(-WEATHER_RATE * seconds));
    this.#draw();

    const { x, y, scale } = scene.camera;
    const key = `${x.toFixed(2)} ${y.toFixed(2)} ${scale.toFixed(3)}`;
    if (key !== this.#cameraKey) {
      this.#cameraKey = key;
      this.events.onCamera(scene.camera);
    }
  };

  /** Eases towards the latest snapshot, so seasons flow instead of stepping. */
  #blendWeather(scene: Scene, share: number): void {
    const { weatherNow, weatherTarget, weather } = scene;
    const pixels = weather.resource as Uint8Array;
    let changed = false;
    for (let i = 0; i < weatherNow.length; i++) {
      const now = weatherNow[i] ?? 0;
      const next = now + ((weatherTarget[i] ?? 0) - now) * share;
      weatherNow[i] = next;
      const rounded = Math.round(next);
      if (pixels[i] !== rounded) {
        pixels[i] = rounded;
        changed = true;
      }
    }
    if (changed) weather.update();
  }

  #draw(): void {
    const scene = this.#scene;
    if (!scene) return;
    const { camera } = scene;
    const { width, height } = camera.viewport;
    const uniforms = this.#uniforms.uniforms;
    uniforms.uCentre = new Float32Array([camera.x, camera.y]);
    uniforms.uHalfView = new Float32Array([width / 2 / camera.scale, height / 2 / camera.scale]);
    uniforms.uPixel = 1 / camera.scale;
    // Wrapped well before 32-bit floats lose the fraction that moves water.
    uniforms.uTime = this.#seconds % 7200;
    uniforms.uClouds = this.#options.clouds ? 1 : 0;
    uniforms.uLayerFrom = this.#layerFrom;
    uniforms.uLayerTo = this.#layerTo;
    uniforms.uLayerMix = this.#layerMix;
    uniforms.uNatural =
      (this.#layerFrom === 0 ? 1 - this.#layerMix : 0) + (this.#layerTo === 0 ? this.#layerMix : 0);
    this.#uniforms.update();

    this.#marker.visible = this.#marked !== null;
    if (this.#marked) this.#marker.position.copyFrom(camera.toScreen(this.#marked));
    this.#renderer.render(scene.root);
  }
}
