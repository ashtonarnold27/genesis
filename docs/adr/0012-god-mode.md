# 12. Acts are commands, and their consequences are not

## Decision

Everything a person does to a world by hand is an `Act`: a deed, a place, a radius and a strength. Acts go into the same [command log](0002-command-log.md) as changes of climate, so they replay, branch and save without any code of their own.

An act does only what happens in that instant. A meteor digs a crater, kills some of those nearby, lights fires and throws up dust. Whatever follows comes from the rules that were there already.

## Land is worked out, never stored

Reshaped land is a pure function of the first world and the acts that shaped it. Snapshots hold those acts and no terrain, which keeps them small. The last three versions of the land are cached, so stepping back and forth over an edit does not work it out again.

Only elevation and rain are painted. The rest follows, in the order nature has it:

1. Water drains over the new heights and fills whatever has no way out.
2. Rain is adjusted by how much more or less the new mountains catch, compared with the old ones. Taking the ratio of the two leaves land far from the edit as it was.
3. Water drains again with the new rain, then temperature and biomes are read off.

Erosion is not repeated. It would take seconds and wipe out what somebody has just drawn.

A brush touches the land dozens of times in one stroke, so its touches only change a draft, and the page receives the patch of terrain around each one. Rivers and biomes follow when the brush is lifted.

## People adapt the next morning

Homes on drowned land are lost, and people flee to the nearest ground that can carry them or drown. This happens at the start of the next day and not at once. The state after an act then depends on the log alone, and not on whether somebody was looking at the map in between.

## How disasters spread

|             |                                                                                                                                                                                                                                                                           |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Fire**    | Each region has fuel (its plants) and dryness (soil, weather, season). Burning regions light their neighbours, more easily downwind. Burnt ground has nothing left to burn until plants return. Lightning uses the same rules, so fires also occur without anyone's help. |
| **Plague**  | People are healthy, incubating, ill or immune. They infect those they share a place with, and neighbours in proportion to how good the road is. There is no code for carrying it further: travellers and traders do that by walking.                                      |
| **Dust**    | One number for the sky. It lowers warmth and growth everywhere until it settles, so an eruption can be felt on the far side of the continent.                                                                                                                             |
| **Weather** | A spell is a circle with days left. The normal weather model runs inside it with other numbers.                                                                                                                                                                           |

## Undo is not time travel

Undo takes back what was done on the present day, from a snapshot taken before each act or stroke. Once a day has passed there are consequences, and the way back is the [timeline](0009-time-travel.md): go to that day and the change starts a new branch.

## Measured

In WebAssembly under Node, on a 4-core cloud machine:

|                         |              |
| ----------------------- | ------------ |
| First touch of a brush  | about 105 ms |
| Working out new land    | about 300 ms |
| Longest of all 15 deeds | 407 ms       |
| Snapshot for undo       | about 1 ms   |

`npm run test:parity` does every deed in turn and compares the land and the state with the native build, bit for bit.

What one act did to the world `early-9` after 120 years, when 476 people lived there. Both copies ran on for six years (`genesis act <deed> 120 6 early-9`):

|                                 | Died of it | People later | Without it |
| ------------------------------- | ---------- | ------------ | ---------- |
| Eruption on the largest village | 37         | 449          | 501        |
| Plague, six people infected     | 12         | 484          | 501        |
| Drought for two years           | 0          | 492          | 501        |

One world is an anecdote and not a statistic, and differences of a few people are chance.

## Cost

- Plate borders stay where they were, so a painted mountain range has no plates to explain it.
- Ore is fixed by the first world and does not move with the land.
- Loading a save works out the land once, which adds about 0.3 s.
- A long session of painting makes a long log. Each touch takes 28 bytes.
