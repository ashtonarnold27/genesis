import { Laboratory } from '../lab/laboratory';
import { OUTCOMES } from '../lab/outcomes';
import { type Question, seedOf } from '../lab/questions';
import { type Comparison, compare, correct, quantile } from '../lab/statistics';
import type { Ending } from '../lab/trial';
import { readYears, type Year } from './analytics';
import { notify, useStore } from './store';

/** One side of a trial, as the page keeps it. */
export interface Life extends Omit<Ending, 'years'> {
  years: Year[];
}

/** Something that an earlier experiment found, to be tested in other worlds. */
export interface Claim {
  /** Index into `OUTCOMES`. */
  outcome: number;
  /** Whether the second side should have more of it. */
  more: boolean;
}

export interface Experiment {
  question: Question;
  /** How many worlds an earlier experiment used up. */
  first: number;
  /** What this one is to confirm, or nothing if it looks at everything. */
  claims: readonly Claim[];
  years: number;
  /** One for each world: how far it is, from 0 to 1. */
  progress: number[];
  /** One for each world, once both sides have been lived. */
  lives: ([Life, Life] | null)[];
  running: boolean;
  startedAt: number;
}

const laboratory = new Laboratory();

const update = (change: (experiment: Experiment) => Partial<Experiment>) =>
  useStore.setState(({ experiment }) =>
    experiment ? { experiment: { ...experiment, ...change(experiment) } } : {},
  );

export function startExperiment(
  question: Question,
  worlds: number,
  years: number,
  { first, claims }: Pick<Experiment, 'first' | 'claims'> = { first: 0, claims: [] },
): void {
  const experiment: Experiment = {
    question,
    first,
    claims,
    years,
    progress: new Array(worlds).fill(0),
    lives: new Array(worlds).fill(null),
    running: true,
    startedAt: Date.now(),
  };
  useStore.setState({ experiment });
  void laboratory.run(question, { first, count: worlds }, years, {
    onProgress: (world, done) =>
      update(({ progress }) => ({ progress: progress.with(world, done) })),
    onEnd: (world, endings) => {
      const [a, b] = endings.map((end) => ({ ...end, years: readYears(end.years) }));
      if (!a || !b) return;
      update(({ lives, progress }) => {
        const next = lives.with(world, [a, b]);
        const running = next.includes(null);
        if (!running && useStore.getState().dialog !== 'experiments') {
          notify(`The experiment is done. ${question.ask}`);
        }
        return { lives: next, progress: progress.with(world, 1), running };
      });
    },
    onFailure: (message) => {
      update(() => ({ running: false }));
      notify(`The experiment had to stop. ${message}`);
    },
  });
}

/**
 * Tests what an experiment found in as many worlds that had no part in it.
 * What is found by looking at eight things may be there by luck. What was named
 * beforehand and turns up again hardly can.
 */
export function retest(
  { question, first, lives, years }: Experiment,
  found: readonly (Finding | null)[],
): void {
  const claims = claimsOf(found);
  startExperiment(question, lives.length, years, { first: first + lives.length, claims });
}

export const claimsOf = (found: readonly (Finding | null)[]): Claim[] =>
  found.flatMap((finding, outcome) =>
    finding?.verdict === 'clear' ? [{ outcome, more: finding.comparison.shift > 0 }] : [],
  );

export function stopExperiment(): void {
  laboratory.stop();
  update(() => ({ running: false }));
}

/** How much of all the work is done, from 0 to 1. */
export const doneOf = ({ progress }: Experiment) =>
  progress.reduce((sum, done) => sum + done, 0) / progress.length;

/** The last two are about claims. */
export type Verdict = 'clear' | 'maybe' | 'none' | 'held' | 'failed';

export interface Finding {
  comparison: Comparison;
  /** Nothing where this was not what the experiment was about. */
  verdict: Verdict | null;
}

/** What the worlds so far say about each of the `OUTCOMES`. */
export function findings(
  lives: readonly [Life, Life][],
  claims: readonly Claim[] = [],
): (Finding | null)[] {
  const compared = OUTCOMES.map(({ of }) =>
    compare(lives.map(([a, b]) => [of(a.years), of(b.years)])),
  );
  if (claims.length > 0) {
    const chances = correct(
      claims.map(({ outcome, more }) => {
        const { shift = 0, p = 1 } = compared[outcome] ?? {};
        // The direction was named beforehand, so only luck in that direction counts.
        return (more ? shift > 0 : shift < 0) ? p / 2 : 1;
      }),
    );
    return compared.map((comparison, i) => {
      if (!comparison) return null;
      const claim = claims.findIndex(({ outcome }) => outcome === i);
      if (claim < 0) return { comparison, verdict: null };
      return { comparison, verdict: (chances[claim] ?? 1) < 0.05 ? 'held' : 'failed' };
    });
  }
  const chances = correct(compared.map((one) => one?.p ?? 1));
  return compared.map((comparison, i) => {
    if (!comparison) return null;
    const verdict = (chances[i] ?? 1) < 0.05 ? 'clear' : comparison.p < 0.05 ? 'maybe' : 'none';
    return { comparison, verdict };
  });
}

/** The middle half of all worlds in each year, and their median. */
export function spread(histories: readonly Year[][], of: (year: Year) => number) {
  const span = Math.min(...histories.map((years) => years.length));
  return Array.from({ length: span }, (_, year) => {
    const values = histories.flatMap((years) => {
      const one = years[year];
      return one ? [of(one)] : [];
    });
    return {
      low: quantile(values, 0.25),
      middle: quantile(values, 0.5),
      high: quantile(values, 0.75),
    };
  });
}

/** Every world and every outcome, as text that a spreadsheet can open. */
export function experimentCsv({ question, first, lives }: Experiment): string {
  const quote = (text: string) => `"${text.replaceAll('"', '""')}"`;
  const head = ['world', 'side', ...OUTCOMES.map(({ title }) => title)].map(quote);
  const rows = lives.flatMap((pair, world) =>
    (pair ?? []).map((life, side) => [
      quote(seedOf(first + world)),
      quote(question.arms[side]?.name ?? ''),
      ...OUTCOMES.map(({ of }) => Number(of(life.years).toFixed(4))),
    ]),
  );
  return `${[head, ...rows].map((row) => row.join(',')).join('\n')}\n`;
}
