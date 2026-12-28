# Performance report

How fast Genesis runs, what makes it so, and where it stops being fast. All figures come from commands in this repository, and one short section says what has not been measured.

## The engine

`npm run measure -- aurora 250`, in Node 22, on one thread of an Intel Xeon at 2.3 GHz in a virtual machine. An ordinary laptop should do better, but that is an expectation and not a measurement.

| Year | People | Settlements | One year (ms) | Per person and day (ns) | One frame (ms) | Roads and realms (ms) | Save (ms) | Save (KB) |
| ---: | -----: | ----------: | ------------: | ----------------------: | -------------: | --------------------: | --------: | --------: |
|   10 |    196 |           0 |           173 |                   2,445 |           0.47 |                  0.22 |       0.8 |       458 |
|   50 |    351 |           2 |           367 |                   2,904 |           0.75 |                  0.28 |       1.0 |       624 |
|  100 |    621 |           5 |           366 |                   1,637 |           0.51 |                  0.35 |       1.1 |       898 |
|  150 |    972 |          12 |           457 |                   1,307 |           0.59 |                  0.44 |       1.4 |     1,259 |
|  200 |  1,651 |          48 |           638 |                   1,074 |           0.62 |                  0.93 |       2.4 |     1,853 |
|  250 |  2,721 |         164 |         1,065 |                   1,087 |           0.59 |                  1.98 |       3.1 |     2,769 |

- Making the world takes 2.1 seconds.
- Memory stays at 83 MB throughout.
- "One frame" is everything the worker collects for the page. Roads and realms change slowly and are collected less often.
- The timings vary by a few tens of percent from run to run on this machine. The row for year 50 looks like such a case.

A young world costs about 130 ms a year whoever lives in it, for weather and plants in 10,240 regions. Each person then adds roughly a third of a second for every thousand of them. Costs grow in step with the population, and not faster, because nobody ever looks at everybody: people deal with those in the same region and with at most eight friends.

The fastest setting asks for one year a second. Here, that holds until about 2,500 people. Beyond that, years simply take longer, and the map stays smooth because the simulation has a thread of its own.

## The page

Chrome's own counters, with the 250-year-old world open at 1440 × 900:

| Speed            | Script per frame | Layout per frame |
| ---------------- | ---------------: | ---------------: |
| 6 days a second  |           4.3 ms |           0.4 ms |
| 1 month a second |           3.5 ms |           0.4 ms |
| 1 year a second  |           3.8 ms |           0.5 ms |

A frame at 60 frames a second has 16.7 ms.

What a visitor downloads, compressed: 242 KB of script, 172 KB of engine, 8 KB of styles, and the fonts. The old world for the tour is 2.7 MB, and only comes when asked for.

## What made the difference

**A thread of its own.** The engine never blocks the page, and results are handed over without copying ([record 4](adr/0004-single-worker.md)).

**Plain arrays.** What is needed together lies together, one array for each kind of fact about people ([record 6](adr/0006-data-layout.md)).

**Weather is worked out coarsely.** The noise behind it is computed for every few regions and blended in between, because fronts are far wider than a region.

**Most options lose.** Deciding what to do is the largest single cost, at over a third of a crowded year. An option is now compared with the worst one kept before anything else is done with it.

**Looking somebody up is not a search.** People know each other by number, and the number now leads straight to the place where that person is stored. This and the change above took about 9% off a crowded year, and every fingerprint of every test world stayed the same.

**The map is one shader.** Land, snow, seasons, fire and borders are drawn in one pass from small textures, so more people hardly matter to it ([record 5](adr/0005-terrain-shader.md)). If frames take too long, it lowers its own resolution.

## What has not been measured

- **Frames per second on a real graphics card.** The machine used here has none, and draws in software.
- Phones, tablets, Firefox and Safari.

## Where the limit is

Populations keep growing slowly for centuries, so a very old world gets slow. A year with 5,000 people should take around two seconds here. The next step would be to split the land between threads, which needs shared memory, and with it a server that sends particular headers. GitHub Pages cannot do that, so it was left out on purpose.
