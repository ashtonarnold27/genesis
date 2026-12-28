import { BRUSHES, type Deed } from '@genesis/protocol';

export interface Tool {
  deed: Deed;
  name: string;
  /** What it does, for the tools panel. */
  hint: string;
  /** What a timeline that began with it is called. */
  mark: string;
  /** Cells. */
  radius: number;
  least: number;
  most: number;
  strength: number;
}

const tool = (
  deed: Deed,
  name: string,
  mark: string,
  [least, radius, most]: [number, number, number],
  strength: number,
  hint: string,
): Tool => ({ deed, name, mark, hint, radius, least, most, strength });

/** Everything a person can do to the world, in the order it is offered. */
export const TOOLS: { group: string; tools: Tool[] }[] = [
  {
    group: 'Land',
    tools: [
      tool(
        'raise',
        'Raise',
        'new hills',
        [4, 14, 50],
        0.5,
        'Paint hills, mountains or new land. Rivers find another way when you let go.',
      ),
      tool(
        'lower',
        'Lower',
        'sunken land',
        [4, 14, 50],
        0.5,
        'Dig valleys and lakes, or let the sea in.',
      ),
      tool('smooth', 'Smooth', 'gentler land', [4, 16, 50], 0.5, 'Wear down whatever is steep.'),
      tool(
        'moisten',
        'Wetter',
        'wetter land',
        [8, 24, 70],
        0.5,
        'More rain falls here from now on. Forests and rivers grow.',
      ),
      tool(
        'parch',
        'Drier',
        'drier land',
        [8, 24, 70],
        0.5,
        'Less rain falls here from now on. Deserts spread.',
      ),
    ],
  },
  {
    group: 'Weather',
    tools: [
      tool(
        'rains',
        'Long rain',
        'long rain',
        [16, 45, 80],
        0.8,
        'Months of rain. Soil fills up and fires go out.',
      ),
      tool(
        'drought',
        'Drought',
        'drought',
        [16, 45, 80],
        0.8,
        'Two years with hardly any rain. Soil dries out and plants wither.',
      ),
      tool(
        'frost',
        'Deep cold',
        'deep cold',
        [16, 45, 80],
        0.8,
        'Half a year of bitter cold, whatever the season.',
      ),
    ],
  },
  {
    group: 'Disasters',
    tools: [
      tool(
        'fire',
        'Wildfire',
        'wildfire',
        [4, 8, 30],
        0.8,
        'It spreads with the wind, for as long as there is something dry to burn.',
      ),
      tool(
        'plague',
        'Plague',
        'plague',
        [4, 10, 40],
        0.7,
        'A few people fall ill. It travels with them, and faster along roads.',
      ),
      tool(
        'quake',
        'Earthquake',
        'earthquake',
        [12, 40, 80],
        0.8,
        'Homes come down. Worst where two plates meet.',
      ),
      tool(
        'eruption',
        'Volcano',
        'volcano',
        [12, 28, 60],
        0.9,
        'A new mountain, and ash that dims the sun for a year or more.',
      ),
      tool(
        'meteor',
        'Meteor',
        'meteor',
        [8, 20, 60],
        0.9,
        'A crater, fires around it, and dust in the sky.',
      ),
    ],
  },
  {
    group: 'Gifts',
    tools: [
      tool(
        'bounty',
        'Bounty',
        'bounty',
        [8, 24, 60],
        0.9,
        'Plants, game and soil recover at once.',
      ),
      tool(
        'arrival',
        'Newcomers',
        'newcomers',
        [4, 8, 20],
        1,
        'Two dozen people arrive from beyond the map.',
      ),
    ],
  },
];

const byDeed = new Map(TOOLS.flatMap(({ tools }) => tools.map((item) => [item.deed, item])));

export const toolFor = (deed: string): Tool | undefined => byDeed.get(deed as Deed);

export const isBrush = (deed: Deed | null) => deed !== null && BRUSHES.has(deed);
