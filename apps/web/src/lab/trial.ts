import {
  DEEDS,
  DEFAULT_SETTINGS,
  SITE_FIELDS,
  type WorldSettings,
  yearEnd,
} from '@genesis/protocol';
import type { Arm, Question } from './questions.ts';

/** The parts of the engine that a trial needs. */
export interface Subject {
  tick(): number;
  advance(days: number): void;
  setClimate(warmth: number, rainfall: number): void;
  act(kind: number, x: number, y: number, radius: number, strength: number): unknown;
  /** See `SITE_FIELDS`. */
  sites(): Float32Array;
  people(): Float32Array;
  snapshot(): Uint8Array;
  restore(bytes: Uint8Array): void;
  history(): Uint32Array;
  free(): void;
}

/** How one side of a trial turned out. */
export interface Ending {
  settings: WorldSettings;
  /** See `YEAR_FIELDS`. */
  years: Uint32Array;
  /** The last day, for whoever wants to go there. */
  snapshot: Uint8Array<ArrayBuffer>;
}

/** Years between reports of progress. */
const STRIDE = 5;

/**
 * Lets one world live through both sides of a question.
 *
 * If they part ways later on, the years before are lived once, and both sides
 * go on from the same day. Then whatever differs is due to the one thing that
 * was done.
 */
export function runTrial(
  build: (settings: WorldSettings) => Subject,
  { arms, from }: Question,
  seed: string,
  years: number,
  report: (done: number) => void = () => {},
): [Ending, Ending] {
  const shared = from > 0;
  const work = shared ? 2 * years - from : 2 * years;
  let lived = 0;
  const live = (subject: Subject, until: number) => {
    for (let year = STRIDE; year < until + STRIDE; year += STRIDE) {
      const days = yearEnd(Math.min(year, until) - 1) - subject.tick();
      if (days <= 0) continue;
      subject.advance(days);
      lived += days;
      report(Math.min(1, lived / yearEnd(work - 1)));
    }
  };
  const settingsOf = (arm: Arm) => ({ ...DEFAULT_SETTINGS, ...arm.settings, seed });
  const end = (subject: Subject, arm: Arm): Ending => {
    intervene(subject, arm);
    live(subject, years);
    return {
      settings: settingsOf(arm),
      years: subject.history(),
      snapshot: subject.snapshot().slice(),
    };
  };

  const [first, second] = arms;
  const subject = build(settingsOf(first));
  try {
    if (shared) {
      live(subject, from);
      const crossroads = subject.snapshot();
      const a = end(subject, first);
      subject.restore(crossroads);
      return [a, end(subject, second)];
    }
    const a = end(subject, first);
    const other = build(settingsOf(second));
    try {
      return [a, end(other, second)];
    } finally {
      other.free();
    }
  } finally {
    subject.free();
  }
}

function intervene(subject: Subject, { climate, act }: Arm): void {
  if (climate) subject.setClimate(climate.warmth, climate.rainfall);
  if (!act) return;
  const [x, y] = busiest(subject);
  subject.act(DEEDS.indexOf(act.deed), x, y, act.radius, act.strength);
}

/** Where most people live. */
function busiest(subject: Subject): [number, number] {
  const sites = subject.sites();
  let best = -1;
  for (let i = 0; i < sites.length; i += SITE_FIELDS) {
    if ((sites[i + 3] ?? 0) > (sites[best + 3] ?? 0)) best = i;
  }
  // Before there are places, anybody will do.
  const [, x = 0, y = 0] = best < 0 ? subject.people() : sites.subarray(best);
  return [x, y];
}
