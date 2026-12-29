import type {
  Annal,
  Branch,
  Deed,
  Family,
  Frame,
  Language,
  Realm,
  Stage,
  WorldData,
  WorldSettings,
} from '@genesis/protocol';
import type { LayerId } from '@genesis/renderer';
import { create } from 'zustand';
import type { Comparison } from '../compare/gather';
import type { Experiment } from './lab';

export interface Cell {
  x: number;
  y: number;
}

export interface Selection extends Cell {
  /** The way water takes to the sea, as `x, y` pairs. Null until known. */
  route: Float32Array | null;
}

/** Something that takes a journey through history to make. */
export interface Making {
  what: 'film' | 'book' | 'comparison';
  /** From 0 to 1. */
  done: number;
}

/** What the Share dialog offers. */
export interface Links {
  /** Leads to the day being shown. Null if too much was done to fit in a link. */
  moment: string | null;
  world: string;
  tick: number;
  changes: number;
  /** Roughly how long the first takes to open, in seconds. */
  wait: number;
}

/** A day on one branch of history. */
export interface Moment {
  branch: number;
  tick: number;
}

export type Dialog =
  | 'new'
  | 'saves'
  | 'help'
  | 'chronicle'
  | 'analytics'
  | 'experiments'
  | 'compare'
  | 'share'
  | 'family'
  | 'languages'
  | 'book'
  | null;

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
  night: boolean;
  selection: Selection | null;
  /** Id of the person being looked at. */
  person: number | null;
  /** Spoken today, largest first. */
  languages: Language[];
  /** Whose family is being looked at. */
  kinOf: number | null;
  /** What is known of that family, and who of it is alive. */
  family: { id: number; tree: Family | null; kin: Uint32Array } | null;
  /** Whether that family stands out on the map. */
  kinShown: boolean;
  /** Id of the realm being looked at. */
  realm: number | null;
  /** The slow-moving parts of the latest frames that had them. */
  realms: Realm[];
  annals: Annal[];
  /** See `RoadMap.harbours`. */
  harbours: Float32Array;
  /** Whether the map keeps that person in view. */
  following: boolean;
  /** Every completed year. See `YEAR_FIELDS`. */
  history: Uint32Array | null;
  playing: boolean;
  speed: number;
  branches: Branch[];
  timelineOpen: boolean;
  /** Where a finger or pointer holds the playhead. Time stands still meanwhile. */
  scrub: Moment | null;
  /** Where the worker was asked to go, until a frame shows that it knows. */
  bound: Moment | null;
  toolsOpen: boolean;
  /** What the next touch of the map does. Null looks at things instead. */
  tool: Deed | null;
  /** Cells. */
  toolRadius: number;
  /** From 0 to 1. */
  toolStrength: number;
  /** Whether the brush is on the land. Time stands still meanwhile. */
  painting: boolean;
  dialog: Dialog;
  /** The latest question put to many worlds. It goes on while the map is used. */
  experiment: Experiment | null;
  /**
   * The film, book or comparison being made, and how much of it is done, from 0 to 1. The
   * map travels through history meanwhile, so everything else has to wait.
   */
  making: Making | null;
  /** The book that was made last. */
  book: { pages: string; name: string } | null;
  /** The day that a link leads to, while the world is still growing towards it. */
  destination: { tick: number; changes: number } | null;
  /** Links to the day being shown and to the world alone. */
  links: Links | null;
  /** The timelines that were compared last. */
  comparison: Comparison | null;
  /** The step of the guided tour. Null while there is none. */
  tour: number | null;
  /** Whether a newcomer is offered the tour. */
  invited: boolean;
  /** Whether this copy of the page comes with a world that has grown old. */
  showcase: boolean;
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
  night: false,
  selection: null,
  person: null,
  languages: [],
  kinOf: null,
  family: null,
  kinShown: false,
  realm: null,
  realms: [],
  annals: [],
  harbours: new Float32Array(0),
  following: false,
  history: null,
  playing: true,
  speed: 1,
  branches: [],
  // Small screens need the room for the map.
  timelineOpen: matchMedia('(min-width: 861px) and (min-height: 700px)').matches,
  scrub: null,
  bound: null,
  toolsOpen: false,
  tool: null,
  toolRadius: 14,
  toolStrength: 0.5,
  painting: false,
  dialog: null,
  experiment: null,
  making: null,
  book: null,
  comparison: null,
  destination: null,
  links: null,
  tour: null,
  invited: false,
  showcase: false,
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
