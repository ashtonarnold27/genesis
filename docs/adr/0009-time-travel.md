# 9. Time travel by running forwards again

## Decision

The engine only runs forwards. To show an earlier day, the worker restores the nearest snapshot before it (a keyframe) and simulates the rest again, repeating each recorded command on its day. A `Timeline` in the worker owns all of this. The simulation knows nothing about it.

History is never rewritten. Changing the climate in the past starts a new branch from that day, and the branch that was being watched stays as it is.

## Why

**Exact without storing everything.** [Determinism](0001-determinism.md) makes the repeated days identical to the first time. A keyframe is therefore only a cache. Where keyframes lie, or whether one is lost, affects how fast a day is reached and never what is seen there.

**Branches are cheap.** A branch is a parent, a day, and a [command log](0002-command-log.md). It reads everything before the split through its parent. Its first keyframe lies on the day of the split, because on that same day the parent may go on to receive a different command.

## Where keyframes go

Even spacing in years would be wrong: a year with 1,000 people takes many times longer to repeat than one with 100. Keyframes are spaced by work instead, counted in person-days. The population curve gives that number, so there is no clock involved, it is known for loaded worlds, and tests can check it.

There is room for 128 MB of them. When that is full, the keyframe whose loss leaves the least work to repeat is dropped, and new ones are spaced further apart. Every moment stays about equally quick to reach, however long history gets. Saves use the same rule with 16 MB.

## World files

A saved world can be downloaded and opened elsewhere. The file holds the settings, every branch with its commands, and the same keyframes as a save, compressed. Since files come from strangers, the page checks the whole header, and that each branch leads back to the first. The engine checks the snapshots. A damaged keyframe is dropped, and the days are lived again instead.

## Restoring quickly

A restore used to take about 75 ms, because it rebuilt everything fixed by the world and hashed the world again. The engine now keeps its first day and restores from a copy of that, which takes about 1 ms.

## Measured

The world `genesis` after 150 years, with 1,174 people, in WebAssembly under Node on a 4-core cloud machine:

|                        |                                               |
| ---------------------- | --------------------------------------------- |
| Living through it once | 32 s                                          |
| Reaching any day of it | 0.1 s typically, 0.3 s at worst over 40 jumps |
| Keyframes              | 179, which fills the room                     |

With only 16 MB, a history of 100 years took 0.25 s typically and 0.7 s at worst.

## Cost

- Memory. The limit is one constant, `ROOM`.
- Everything that changes must be in the snapshot. A forgotten field would make replay drift, so the tests compare state hashes after going back and forth.
- A save from before time travel, or one that lost its keyframes, has to run through its history once before all of it is quick to reach.
