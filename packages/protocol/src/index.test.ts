import { describe, expect, it } from 'vitest';
import { dateFromTick, seasonName } from './index';

describe('calendar', () => {
  it('matches the engine (see crates/genesis-sim/src/calendar.rs)', () => {
    expect(dateFromTick(0)).toEqual({ year: 1, month: 2, day: 1 });
    expect(dateFromTick(299)).toEqual({ year: 1, month: 11, day: 30 });
    expect(dateFromTick(300)).toEqual({ year: 2, month: 0, day: 1 });
  });

  it('names northern seasons', () => {
    expect([0, 2, 6, 8, 11].map(seasonName)).toEqual([
      'Midwinter',
      'Early spring',
      'Midsummer',
      'Early autumn',
      'Early winter',
    ]);
  });
});
