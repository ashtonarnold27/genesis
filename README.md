# Genesis

**An emergent civilization simulation engine that runs entirely in your browser.** [Open the live demo](https://ashtonarnold27.github.io/genesis/).

[![Checks](https://github.com/ashtonarnold27/genesis/actions/workflows/ci.yml/badge.svg)](https://github.com/ashtonarnold27/genesis/actions/workflows/ci.yml)

![270 years in eleven seconds: camps on two shores become villages, roads join them, and then ships cross the sea between them](docs/images/history.webp)

_270 years of one world. Nobody drew any of it. The film was made with the button in the app._

Genesis grows whole worlds from a few words. Plates collide and raise mountains, rivers carve them down, winds carry rain, and snow comes and goes with the seasons. Then people arrive: five small bands who gather, hunt, make friends, raise children and spread across the land. In time somebody works out how to grow food, and camps turn into villages. Nobody scripts what they do. You can click any of them and see why they did it.

There is no server, no account and no paid service. The engine is written in Rust, compiled to about 220 KB of compressed WebAssembly, and runs on your own machine.

## If you have five minutes

1. **[Take the tour](https://ashtonarnold27.github.io/genesis/)** (one minute). It opens a world that has already lived through 270 years.
2. **Click a person and read "Why".** Those are the numbers the decision was made with, not a story made up afterwards.
3. **Drag the timeline back a century and change the climate.** The old history stays, and a second one grows beside it.
4. **Read [`mind.rs`](crates/genesis-sim/src/people/mind.rs)**, where people make up their minds, or [record 9](docs/adr/0009-time-travel.md) on how time travel works.

## Two links, one meteor

One corner of a world in the year 70. [In the first history](https://ashtonarnold27.github.io/genesis/#seed=deep-pass&land=0.32&islands=1&day=25040&print=cea81726b16385f8&look=952_360_7.00_realms), the town of Hajitford rules the whole coast, after three wars and a string of pacts. [In the second](https://ashtonarnold27.github.io/genesis/#seed=deep-pass&land=0.32&islands=1&day=25040&print=f06dbf7453337c86&done=DZxjuHa4KjiAAQ&look=952_360_7.00_realms), a meteor fell on Hajitford soon after its realm was founded, and killed 24 people. The town of Gajden, further south, wears the crown instead. The round lake is the crater.

![The same coast twice. Left, a red realm called Hajitford covers it. Right, there is a round lake where Hajitford stood, and a green realm called Gajden](docs/images/meteor.jpg)

Neither history is stored anywhere. Each link holds a seed, a day and a list of what was done, which here is one meteor in 16 letters. Your browser lives through the 70 years again, in about half a minute, and checks a fingerprint to make sure that it all came out the same. [Record 24](docs/adr/0024-moment-links.md) explains how.

## What it does

- **People with minds of their own.** Everyone has needs, a character, friends, family and a memory of places, which may be out of date or hearsay. They weigh up what to do from that, and you can see the exact numbers.
- **Settlements nobody placed.** Farming has to be invented. Good soil and company hold people, paths wear into roads, and a few towns grow into walled cities fed by the country around them.
- **Families you can follow for centuries.** Everyone who was ever born is on record. Walk from a queen back to the first people, or light up all living descendants of somebody long dead.
- **An economy without a price list.** Each village values goods by what it has and lacks. News of a market travels by word of mouth, and traders walk after it.
- **Ships, once somebody thinks of them.** A person who fishes invents the boat, and a weaver the sail. Trade finds the sea lanes, families settle islands nobody could walk to, and storms take some of them.
- **Languages that nobody designed.** Children learn from their parents and get a little wrong. Peoples who lose touch stop understanding each other, neighbours borrow words, and towns are named in what is spoken there.
- **Realms that rise and fall.** Leaders weigh trust, need and ambition before they make a pact or go to war. Twelve ideas, from pottery to coinage, are thought of at work and spread with travellers. Each realm's banner is worked out from where it began, who founded it and how it is ruled.
- **Worlds with causes.** Plates raise mountains, rivers carve them down, and deserts lie where the air arrives dry.
- **Time travel and branches.** Go to any day that has passed and see it exactly as it was. Change something, and lay the two histories over each other as maps of the same day.
- **Questions put to many worlds.** One history proves nothing, so ask what islands, warmth or a plague do in up to 48 worlds. An exact test says whether the difference is more than luck, and a second round in fresh worlds whether it holds up. [What came out](docs/findings.md).
- **A history book of any world.** One click cuts the past into chapters where it changed course, and sets them in one printable file with a map of every era. Each sentence follows from the record.
- **God mode.** Raise mountains, flood valleys, or send drought, plague, fire and volcanoes. Rivers find new beds, and people cope or move away.
- **Ways to look closer.** Twelve map layers, a night view, charts over all of history, a chronicle that every world writes, and a film of any timeline.
- **Yours to keep.** A link leads to one day of a world, with everything you did to it, and checks on arrival that the history came out the same. Saves stay in your browser, and a world file carries all timelines.

![A bay between two shores, with ships on dotted lanes and jetties below a dozen towns, one of them walled](docs/images/sea.jpg)

![A walled city of 307 people among a dozen towns, roads and fields, beside its panel: what stands there, who leads it and what it sent its capital](docs/images/city.jpg)

![One world in year 303, twice. Left of a movable line it went on as it was, right of it the climate turned colder 92 years ago. Lists name the realms that exist in both or in one](docs/images/compare.jpg)

![Eight measures compared between continents and islands over a dozen worlds, each world a dot, with a verdict on every row](docs/images/experiments.jpg)

![Two pages of a history book: a map above the title and contents, and a chapter called The first war with its map, its numbers and its events](docs/images/book.jpg)

<details>
<summary>More pictures: people, a city by night, a family tree, languages, realms, disasters and maps</summary>

![A generated continent in early spring, with thousands of people glowing amber along its rivers and forests](docs/images/people.jpg)

![The same cities by night: lit windows, torches on a town wall, and roads in the moonlight](docs/images/night.jpg)

![The family tree of a living ruler: three generations of ancestors, some of them rulers too, above the ruler's own children](docs/images/family.jpg)

![The same ten words in six languages, with a guessed family tree. Four have relatives, and one mixes the words of two others](docs/images/languages.jpg)

![Nine realms in their own colours on a dark map. Over each name hangs its banner: a pick, an ear of grain, the sun, a stag and a fish](docs/images/realms.jpg)

![Nine charts that compare a world with the same world after the rain failed, above its turning points and causes of death](docs/images/analytics.jpg)

![Three timelines of one world: the original, one with less rain and one that is warmer, each with its own population curve](docs/images/timelines.jpg)

![A new volcano with burning slopes, two wildfires and a sky full of ash, above the panel of tools](docs/images/disasters.jpg)

![The same land before and after a ridge was painted across it. A long lake has filled behind the ridge](docs/images/shaping.jpg)

![The trade layer: glowing routes between dozens of settlements, beside one town's market with its prices and partners](docs/images/trade.jpg)

![A village and its neighbours, with ripe and bare fields, homes, rivers and paths between them](docs/images/village.jpg)

|                                                                                                          |                                                                                              |
| -------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| ![A person's panel: who they are, the options they weighed and what spoke for each](docs/images/why.jpg) | ![The farmland layer, with villages glowing gold on a dark map](docs/images/farmland.jpg)    |
| ![Snowy mountains with a highlighted route from a peak to the sea](docs/images/valley.jpg)               | ![The rainfall layer, with wet mountain slopes and a dry interior](docs/images/rainfall.jpg) |

</details>

## How it works

```mermaid
flowchart LR
  subgraph Page
    UI[React interface] --> View[PixiJS world view]
  end
  subgraph Worker[Web Worker]
    Host[Simulation host] --> Engine[Rust engine, WebAssembly]
  end
  UI -- commands --> Host
  Host -- snapshots --> View
  UI <--> DB[(IndexedDB)]
```

| Path                      | Responsibility                                          |
| ------------------------- | ------------------------------------------------------- |
| `crates/genesis-core`     | Random streams, noise, grids, hashing                   |
| `crates/genesis-worldgen` | Plates, erosion, climate, rivers, biomes                |
| `crates/genesis-sim`      | Clock, weather, wild food, people, trade, ships, realms |
| `crates/genesis-wasm`     | Browser bindings                                        |
| `crates/genesis-cli`      | Worlds, fingerprints and timings from a terminal        |
| `packages/protocol`       | Messages between the page and the worker                |
| `packages/renderer`       | Shaders, camera and input                               |
| `apps/web`                | Interface, worker and saves                             |

The same seed gives the same world to the last bit, in the browser and natively, and a test proves it on every change. [How Genesis is built](docs/architecture.md) is a tour of the code, and the [decision records](docs/adr) give the reasoning behind the main choices.

## How fast it is

A year of simulated life takes about a third of a second with 600 people, and two seconds with 5,000, on one thread of a 2.3 GHz server processor. The page itself needs about 4 ms of script for a frame. The [performance report](docs/performance.md) has the whole table, what was done to get there, and how to repeat it.

## Run it

You need [Rust](https://rustup.rs), [Node.js](https://nodejs.org) 22 or later, and one build tool:

```sh
cargo install wasm-bindgen-cli --version 0.2.131 --locked
npm install
npm run dev
```

Then open <http://localhost:5173>.

| Command                                            | What it does                                                                    |
| -------------------------------------------------- | ------------------------------------------------------------------------------- |
| `cargo test --workspace`                           | Tests the engine, including properties over random worlds                       |
| `npm run build`                                    | Builds the engine and the app                                                   |
| `npm test`                                         | Tests the TypeScript parts                                                      |
| `npm run measure -- aurora 250`                    | Times the engine in WebAssembly as a world grows old                            |
| `npm run ask -- islands 24 100`                    | Puts a question to many worlds, as Experiments does in the page                 |
| `npm run ask -- islands 24 100 24`                 | The same in 24 worlds that had no part in the first answer                      |
| `npm run showcase`                                 | Grows the old world that the tour opens (about three minutes)                   |
| `npm run test:parity`                              | Checks WebAssembly against native, bit for bit, and the links above             |
| `npm run test:browser`                             | Tests the built app in a real browser (`npx playwright install chromium` first) |
| `cargo run --release -- time ember-coast`          | Times each stage of generation                                                  |
| `cargo run --release -- people 100 ember-coast`    | Follows a population through time                                               |
| `cargo run --release -- act plague 100 5 genesis`  | Compares a world with one that somebody struck                                  |
| `cargo run --release -- map ember-coast world.png` | Draws a world without a browser                                                 |

## Where it stops

- One thread runs the engine, so a year takes longer than a second past about 3,000 people. The [performance report](docs/performance.md) says why, and what would come next.
- A realm has a ruler but no laws or parties, and goods belong to a village rather than to a person. The [decision records](docs/adr) name what each choice costs.
- It has been tested in Chrome, Firefox and the engine of Safari, but without a graphics card, and on emulated phones only.

## License

[MIT](LICENSE)
