# Genesis

**An emergent civilization simulation engine that runs entirely in your browser.**

![A generated world with two continents, snow in the north and forests in the south](docs/images/world.jpg)

Genesis grows whole worlds from a few words. Plates collide and raise mountains, rivers carve them down, winds carry rain, and snow comes and goes with the seasons. Citizens, settlements and civilizations follow in later milestones.

There is no server, no account and no paid service. The engine is written in Rust, compiled to about 42 KB of WebAssembly, and runs on your own machine.

## What works today

- **Worlds with causes.** Deserts lie behind mountains because the air arrives dry. Every river reaches the sea.
- **A living map.** Zoom from the whole continent to a single valley, with seasons, drifting clouds and moving water.
- **Time.** Run history at up to a year per second, and change the climate while it runs.
- **Map layers.** Elevation, temperature, rainfall, biomes and tectonic plates.
- **Inspect any place**, and follow its water to the sea.
- **Links and saves.** A link recreates a world exactly. Saves are kept in your browser.

|                                                                                            |                                                                                              |
| ------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------- |
| ![Snowy mountains with a highlighted route from a peak to the sea](docs/images/valley.jpg) | ![The rainfall layer, with wet mountain slopes and a dry interior](docs/images/rainfall.jpg) |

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
| `crates/genesis-sim`      | Clock, command log, weather, snapshots           |
| `crates/genesis-wasm`     | Browser bindings                                 |
| `crates/genesis-cli`      | Worlds, fingerprints and timings from a terminal |
| `packages/protocol`       | Messages between the page and the worker         |
| `packages/renderer`       | Shaders, camera and input                        |
| `apps/web`                | Interface, worker and saves                      |

The same seed gives the same world to the last bit, in the browser and natively, and a test proves it on every change. The [decision records](docs/adr) explain why that matters, and the reasoning behind the other main choices.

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
| `npm run test:parity`                              | Checks WebAssembly against native, bit for bit                                  |
| `npm run test:browser`                             | Tests the built app in a real browser (`npx playwright install chromium` first) |
| `cargo run --release -- time ember-coast`          | Times each stage of generation                                                  |
| `cargo run --release -- map ember-coast world.png` | Draws a world without a browser                                                 |

## Roadmap

1. **World**: geography, rendering, time _(this version)_
2. **Life**: citizens with needs, personality, memory and Utility AI
3. **Settlement**: families, farming, buildings, and paths that wear into roads
4. **Time**: replay, scrubbing and branching timelines
5. **Economy**: production chains, local prices and trade
6. **God Mode**: terrain editing, climate shifts and disasters
7. **Civilization**: governments, borders, diplomacy and technology
8. **Flagship release**: analytics, a guided tour and a performance report

## License

[MIT](LICENSE)
