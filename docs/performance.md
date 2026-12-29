# Performance report

How fast Genesis runs, what makes it so, and where it stops being fast. All figures come from commands in this repository, and one short section says what has not been measured.

## The engine

`npm run measure -- early-64 300`, in Node 22, on one thread of an Intel Xeon at 2.3 GHz in a virtual machine. An ordinary laptop should do better, but that is an expectation and not a measurement. This is the most crowded of the test worlds.

| Year | People | Settlements | One year (ms) | Per person and day (ns) | One frame (ms) | Roads and realms (ms) | Save (ms) | Save (KB) |
| ---: | -----: | ----------: | ------------: | ----------------------: | -------------: | --------------------: | --------: | --------: |
|   10 |    204 |           0 |           189 |                   2,567 |           0.49 |                  0.22 |       0.8 |       467 |
|   50 |    301 |           7 |           247 |                   2,282 |           0.50 |                  0.28 |       0.8 |       593 |
|  100 |    570 |          18 |           315 |                   1,536 |           0.56 |                  0.34 |       1.0 |       922 |
|  150 |    952 |          56 |           451 |                   1,317 |           0.62 |                  0.53 |       1.4 |     1,271 |
|  200 |  2,005 |         110 |           702 |                     972 |           0.68 |                  0.91 |       1.5 |     2,186 |
|  250 |  4,382 |         272 |         1,511 |                     958 |           0.62 |                  1.57 |       3.9 |     4,211 |
|  300 |  8,216 |         386 |         3,098 |                   1,047 |           0.72 |                  1.85 |       7.1 |     7,405 |

- Making the world takes 2.0 seconds.
- Memory stays at 84 MB throughout.
- "One frame" is everything the worker collects for the page. Roads and realms change slowly and are collected less often.
- The timings vary by a few tens of percent from run to run on this machine.

A young world costs about 130 ms a year whoever lives in it, for weather and plants in 10,240 regions. Each person then adds roughly a third of a second for every thousand of them. Nobody ever looks at everybody: people deal with those in the same region and with at most eight friends. So costs grow nearly in step with the population. The slight rise per person at the end comes from memory: more people no longer fit into the processor's cache.

The fastest setting asks for one year a second. Here, that holds until about 3,000 people. Beyond that, years simply take longer, and the map stays smooth because the simulation has a thread of its own.

## The page

Chrome's own counters, with the 250-year-old world open at 1440 × 900:

| Speed            | Script per frame | Layout per frame |
| ---------------- | ---------------: | ---------------: |
| 6 days a second  |           4.3 ms |           0.4 ms |
| 1 month a second |           3.5 ms |           0.4 ms |
| 1 year a second  |           3.8 ms |           0.5 ms |

A frame at 60 frames a second has 16.7 ms.

What a visitor downloads, compressed: about 310 KB of script, 220 KB of engine, 10 KB of styles, and the fonts. The old world for the tour is 3.5 MB, and only comes when asked for.

## What made the difference

**A thread of its own.** The engine never blocks the page, and results are handed over without copying ([record 4](adr/0004-single-worker.md)).

**Plain arrays.** What is needed together lies together, one array for each kind of fact about people ([record 6](adr/0006-data-layout.md)).

**Weather is worked out coarsely.** The noise behind it is computed for every few regions and blended in between, because fronts are far wider than a region.

**Most options lose.** Deciding what to do is the largest single cost, at over a third of a crowded year. A journey first gets an estimate that is never too low, and is weighed in full only if that could still win. Seven in ten are dropped there. Adding up an option's thirteen reasons turned out to cost more than finding them, so it happens once.

**Remembered prices come from a table.** A price somebody remembers is one of 64 steps, and each used to be turned into a number with an exponential. Together, these two changes took 22% off a year with 9,600 people natively and 15% in WebAssembly, with every fingerprint unchanged.

**Looking somebody up is not a search.** People know each other by number, and the number now leads straight to the place where that person is stored. This and the change above took about 9% off a crowded year, and every fingerprint of every test world stayed the same.

**The map is one shader.** Land, snow, seasons, fire and borders are drawn in one pass from small textures, so more people hardly matter to it ([record 5](adr/0005-terrain-shader.md)). If frames take too long, it lowers its own resolution.

## What has not been measured

- **Frames per second on a real graphics card.** The machine used here has none, and draws in software.
- Real phones and tablets. Touch, small screens, Firefox and the engine of Safari are tested for whether they work, not for speed.

## Where the limit is

Populations keep growing slowly for centuries, so a very old world gets slow. A year with 5,000 people takes around two seconds here, and one with 10,000 around four. The next step would be to split the land between threads, which needs shared memory, and with it a server that sends particular headers. GitHub Pages cannot do that, so it was left out on purpose.
