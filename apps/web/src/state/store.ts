import type { Frame, Stage, WorldData, WorldSettings } from '@genesis/protocol';
import type { LayerId } from '@genesis/renderer';
import { create } from 'zustand';

export interface Cell {
  x: number;
  y: number;
}

export interface Selection extends Cell {
  /** The way water takes to the sea, as `x, y` pairs. Null until known. */
  route: Float32Array | null;
}

export type Dialog = 'new' | 'saves' | 'help' | null;

export const SPEEDS = [
  { days: 6, label: '1×', name: '6 days a second' },
  { days: 30, label: '5×', name: '1 month a second' },
  { days: 90, label: '15×', name: '1 season a second' },
  { days: 360, label: '60×', name: '1 year a second' },
] as const;

interface State {
  world: WorldData | null;
  frame: Frame | null;
  building: { stage: Stage; fraction: number; settings: WorldSettings } | null;
  failure: string | null;
  layer: LayerId;
  clouds: boolean;
  selection: Selection | null;
  /** Id of the person being looked at. */
  person: number | null;
  /** Whether the map keeps that person in view. */
  following: boolean;
  /** Every completed year. See `YEAR_FIELDS`. */
  history: Uint32Array | null;
  playing: boolean;
  speed: number;
  dialog: Dialog;
  notice: { id: number; text: string } | null;
  /** Pixels per cell, for the scale bar. */
  scale: number;
}

/**
 * State the interface draws from. Things that change every frame, such as the
 * camera position, stay in the renderer and never pass through here.
 */
export const useStore = create<State>()(() => ({
  world: null,
  frame: null,
  building: null,
  failure: null,
  layer: 'terrain',
  clouds: true,
  selection: null,
  person: null,
  following: false,
  history: null,
  playing: true,
  speed: 1,
  dialog: null,
  notice: null,
  scale: 1,
}));

let notices = 0;

export function notify(text: string): void {
  notices += 1;
  const id = notices;
  useStore.setState({ notice: { id, text } });
  setTimeout(() => {
    if (useStore.getState().notice?.id === id) useStore.setState({ notice: null });
  }, 4200);
}
