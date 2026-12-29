import type { Deed, WorldSettings } from '@genesis/protocol';

/** One of the two histories that are held against each other. */
export interface Arm {
  name: string;
  /** What its land is made with, where that differs from the usual. */
  settings?: Partial<WorldSettings>;
  /** What happens in the year of the question. */
  climate?: { warmth: number; rainfall: number };
  /** Done where most people live. */
  act?: { deed: Deed; radius: number; strength: number };
}

export interface Question {
  id: string;
  ask: string;
  /** What is done, in a sentence. */
  about: string;
  arms: readonly [Arm, Arm];
  /**
   * The year in which the two part ways. Until then they are one history. At 0,
   * they are different lands from the start.
   */
  from: number;
}

export const QUESTIONS: readonly Question[] = [
  {
    id: 'islands',
    ask: 'What do islands change?',
    about: 'The same amount of land, once in continents and once broken up into islands.',
    arms: [
      { name: 'Continents', settings: { islands: 0, land: 0.36 } },
      { name: 'Islands', settings: { islands: 1, land: 0.36 } },
    ],
    from: 0,
  },
  {
    id: 'mountains',
    ask: 'Do mountains keep people apart?',
    about: 'Gentle land against land with towering ranges.',
    arms: [
      { name: 'Gentle land', settings: { mountains: 0.4 } },
      { name: 'High mountains', settings: { mountains: 1.8 } },
    ],
    from: 0,
  },
  {
    id: 'warmth',
    ask: 'What if it got 4° warmer?',
    about: 'One history splits in year 30. In one half, the world warms by four degrees for good.',
    arms: [{ name: 'As it was' }, { name: '4° warmer', climate: { warmth: 4, rainfall: 1 } }],
    from: 30,
  },
  {
    id: 'rain',
    ask: 'What if a third of the rain failed?',
    about: 'One history splits in year 30. In one half, a third less rain falls from then on.',
    arms: [{ name: 'As it was' }, { name: 'Less rain', climate: { warmth: 0, rainfall: 0.67 } }],
    from: 30,
  },
  {
    id: 'plague',
    ask: 'Does a plague leave a mark?',
    about:
      'One history splits in year 30. In one half, a plague breaks out where most people live.',
    arms: [
      { name: 'Spared' },
      { name: 'Plague', act: { deed: 'plague', radius: 40, strength: 1 } },
    ],
    from: 30,
  },
  {
    id: 'newcomers',
    ask: 'What do two dozen newcomers change?',
    about: 'One history splits in year 30. In one half, 24 strangers arrive among the others.',
    arms: [
      { name: 'Nobody new' },
      { name: 'Newcomers', act: { deed: 'arrival', radius: 8, strength: 1 } },
    ],
    from: 30,
  },
  {
    id: 'nothing',
    ask: 'What does a passing shower change?',
    about:
      'A test of the test. One light shower sends every history down another path, but it should not change how histories go. If much stands out here, do not trust the rest.',
    arms: [
      { name: 'No shower' },
      { name: 'A shower', act: { deed: 'rains', radius: 16, strength: 0.05 } },
    ],
    from: 30,
  },
];

/** The same worlds for every question, so that answers can be held together. */
export const seedOf = (world: number) => `trial-${world + 1}`;
