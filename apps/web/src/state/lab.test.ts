import { DEFAULT_SETTINGS, YEAR_FIELDS } from '@genesis/protocol';
import { describe, expect, it, vi } from 'vitest';
import { OUTCOMES } from '../lab/outcomes';
import { QUESTIONS, type Question } from '../lab/questions';
import { shiftText, summary } from '../ui/words';
import { readYears, type Year } from './analytics';

vi.stubGlobal('matchMedia', () => ({ matches: false }));
const { doneOf, experimentCsv, findings, spread } = await import('./lab');
type Life = import('./lab').Life;

const nothing = readYears(new Array(YEAR_FIELDS.length).fill(0))[0] as Year;
const life = (alive: number, more: Partial<Year> = {}): Life => ({
  settings: { ...DEFAULT_SETTINGS, seed: 'trial-1' },
  snapshot: new Uint8Array(),
  years: [0.5, 1].map((share) => ({ ...nothing, alive: alive * share, ...more })),
});
const question = QUESTIONS[0] as Question;
const people = OUTCOMES.findIndex(({ title }) => title === 'People');

describe('what an experiment finds', () => {
  const lives = Array.from({ length: 12 }, (_, i): [Life, Life] => [
    life(200 + 7 * i, { war: 0, hunger: i }),
    life(300 + 11 * i, { war: 0, hunger: 11 - i }),
  ]);

  it('tells a clear difference from none', () => {
    const found = findings(lives);
    expect(found[people]).toMatchObject({ verdict: 'clear' });
    expect(found[OUTCOMES.findIndex(({ title }) => title === 'Starved')]?.verdict).toBe('none');
    expect(summary(found, question)).toBe('Islands: more people.');
    expect(summary(findings(lives.map(([a]) => [a, a])), question)).toBe(
      'Nothing here stands out from luck.',
    );
    expect(findings(lives.slice(0, 5))[people]).toBeNull();
  });

  it('puts a difference into words', () => {
    const comparison = { a: 200, b: 250, shift: 50, low: -4, high: 90, p: 0.2 };
    expect(shiftText(comparison, { relative: true })).toBe('+25%, between −2% and +45%');
    expect(shiftText(comparison, {})).toBe('+50, between −4 and +90');
    expect(shiftText({ ...comparison, low: 0, high: 0 }, {})).toBe('No difference');
  });

  it('follows the middle half of all worlds', () => {
    const [first, last] = spread(
      [100, 200, 300, 400, 500].map((alive) => life(alive).years),
      (year) => year.alive,
    );
    expect(first?.middle).toBe(150);
    expect(last).toEqual({ low: 200, middle: 300, high: 400 });
  });

  it('can be taken to a spreadsheet, finished or not', () => {
    const experiment = {
      question,
      years: 2,
      progress: [1, 0.5],
      lives: [lives[0] ?? null, null],
      running: true,
      startedAt: 0,
    };
    expect(doneOf(experiment)).toBe(0.75);
    const rows = experimentCsv(experiment).trim().split('\n');
    expect(rows).toHaveLength(3);
    expect(rows[1]).toMatch(/^"trial-1","Continents",200,/);
  });
});
