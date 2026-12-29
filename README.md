# Genesis

**An emergent civilization simulation engine that runs entirely in your browser.** [Open the live demo](https://ashtonarnold27.github.io/genesis/).

![270 years in eleven seconds: a few camps become villages, roads join them, and cities and borders appear](docs/images/history.webp)

_270 years of one world. Nobody drew any of it. The film was made with the button in the app._

Genesis grows whole worlds from a few words. Plates collide and raise mountains, rivers carve them down, winds carry rain, and snow comes and goes with the seasons. Then people arrive: five small bands who gather, hunt, make friends, raise children and spread across the land. In time somebody works out how to grow food, and camps turn into villages. Nobody scripts what they do. You can click any of them and see why they did it.

There is no server, no account and no paid service. The engine is written in Rust, compiled to about 170 KB of compressed WebAssembly, and runs on your own machine.

## What works today

- **People with minds of their own.** Everyone has needs, a character, friends, family and a memory of places. They weigh up what to do from what they know, which may be out of date or hearsay.
- **Real explanations.** Click a person to see the options they weighed and the exact numbers that decided it.
- **Farming that has to be invented.** A curious person works it out where wild food runs short, and the skill passes from hand to hand. In some worlds that takes thirty years, and in others more than a century.
- **Villages nobody placed.** Fields, stores and homes belong to a place. Good soil and company hold people there, and worn-out soil or sickness sends them off to start somewhere new.
- **Paths that wear into roads.** Every journey smooths the way a little, and smoother ways are chosen more often.
- **An economy without a price list.** Villages cut timber, dig ore, make tools and weave cloth. Each values goods by what it has and what it lacks, and people get better at what they practise.
- **Traders who go by hearsay.** News of a market travels by word of mouth. Someone who hears that cloth is dear three valleys away loads up and walks, and the routes they wear can be watched at work.
- **A world with a past.** A guided tour opens a world that has already lived through 270 years, so there is a civilization to explore from the first minute.
- **Analytics.** Nine charts over all of history, the turning points, and one timeline held against another. Everything can be read as a table or saved as CSV.
- **Cities.** A few towns outgrow the rest. They are fed by tribute and by farmers who grow food to sell, and their people put up granaries, market halls, wells, temples and walls.
- **Realms that rise and fall.** Settlements choose leaders, and leaders weigh trust, trade, need and ambition before they make a pact, join a neighbour or go to war. Realms that ask too much of their towns break apart.
- **Ideas that travel.** Pottery, the wheel, writing and seven others are thought of at work, and spread with the people who walk between towns.
- **A chronicle.** Every world writes its own history. Choose a line, and travel to the day it happened.
- **Populations that find their own level.** Bands form, split and migrate, and hunger and sickness hold numbers down. None of it is scripted.
- **Worlds with causes.** Deserts lie behind mountains because the air arrives dry. Every river reaches the sea.
- **Nights.** Switch to moonlight, and windows light up the lanes, torches burn on the town walls and cities glow from afar.
- **Films.** Turn a whole timeline into a short video that flies through the centuries, made on your own machine.
- **A living map.** Zoom from the whole continent to a single valley, with seasons, drifting clouds and moving water.
- **Time.** Run history at up to a year per second, and change the climate while it runs.
- **Time travel.** Drag the timeline to any day that has passed and watch it again, exactly as it was.
- **Branching timelines.** Change the climate in the past and a second history grows beside the first. Compare how many people live in each, or follow the same person through both.
- **God mode.** Raise mountains, flood valleys or make a desert bloom. Rivers find new beds, lakes fill behind new ridges, and rain shadows move with the mountains.
- **Disasters with consequences.** Fire runs with the wind through whatever is dry. Plague travels with the people who carry it, faster along good roads. The ash of a volcano dims the sun for a year or more.
- **Nothing is lost.** Undo what you did today, or strike the past and compare the two histories.
- **Map layers.** Elevation, temperature, rainfall, biomes, tectonic plates, wild food, farmland, population, trade and realms.
- **Inspect any place.** Follow its water to the sea, or see who founded a village, how long its stores will last, and what it buys and sells.
- **Links, saves and files.** A link recreates a world from its first day. Saves are kept in your browser, and a world file carries all of its history, branches included, to somebody else.

![A generated continent in early spring, with thousands of people glowing amber along its rivers and forests](docs/images/people.jpg)

![A walled city of 307 people among a dozen towns, roads and fields, beside its panel: what stands there, who leads it and what it sent its capital](docs/images/city.jpg)

![The same cities by night: lit windows, torches on a town wall, and roads in the moonlight](docs/images/night.jpg)

![A map of realms in their own colours, beside a kingdom's panel: its ruler and heir, its neighbours, and the reasons behind its latest pact](docs/images/realms.jpg)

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

| Path                      | Responsibility                                   |
| ------------------------- | ------------------------------------------------ |
| `crates/genesis-core`     | Random streams, noise, grids, hashing            |
| `crates/genesis-worldgen` | Plates, erosion, climate, rivers, biomes         |
| `crates/genesis-sim`      | Clock, weather, wild food, people, trade, realms |
| `crates/genesis-wasm`     | Browser bindings                                 |
| `crates/genesis-cli`      | Worlds, fingerprints and timings from a terminal |
| `packages/protocol`       | Messages between the page and the worker         |
| `packages/renderer`       | Shaders, camera and input                        |
| `apps/web`                | Interface, worker and saves                      |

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
| `npm run showcase`                                 | Grows the old world that the tour opens (about three minutes)                   |
| `npm run test:parity`                              | Checks WebAssembly against native, bit for bit                                  |
| `npm run test:browser`                             | Tests the built app in a real browser (`npx playwright install chromium` first) |
| `cargo run --release -- time ember-coast`          | Times each stage of generation                                                  |
| `cargo run --release -- people 100 ember-coast`    | Follows a population through time                                               |
| `cargo run --release -- act plague 100 5 genesis`  | Compares a world with one that somebody struck                                  |
| `cargo run --release -- map ember-coast world.png` | Draws a world without a browser                                                 |

## Roadmap

1. **World**: geography, rendering, time
2. **Life**: citizens with needs, personality, memory and Utility AI
3. **Settlement**: families, farming, buildings, and paths that wear into roads
4. **Time**: replay, scrubbing and branching timelines
5. **Economy**: production chains, local prices and trade
6. **God Mode**: terrain editing, climate shifts and disasters
7. **Civilization**: governments, borders, diplomacy and technology
8. **Flagship release**: analytics, a guided tour and a performance report _(this version)_

## License

[MIT](LICENSE)
