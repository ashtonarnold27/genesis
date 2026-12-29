# How Genesis is built

A tour of the code for somebody who has never seen it: what the parts are, what happens in one simulated day, and which rules everything else leans on. The [decision records](adr) say why it was done this way and what each choice costs.

## Three programs that talk

```mermaid
flowchart LR
  subgraph Page
    UI[React panels] <--> Store[Store]
    Session --> Store
    Session <--> View[WorldView: canvas, camera, shaders]
  end
  subgraph Worker[Web Worker]
    Host[Worker host] --> Timeline
    Timeline --> Engine[Rust engine]
    Pacer --> Host
  end
  UI --> Session
  Session -- "commands, travel, speed" --> Host
  Host -- "frames as typed arrays" --> Session
```

- **The engine** ([`crates`](../crates)) is Rust and knows nothing of browsers. It can make a world, let days pass, accept commands, and describe what it holds.
- **The worker** ([`apps/web/src/engine`](../apps/web/src/engine)) decides when days pass. `Pacer` turns a speed into a number of days, and `Timeline` keeps the branches and keyframes that time travel needs.
- **The page** draws and listens. [`WorldView`](../packages/renderer/src/world-view.ts) owns the canvas and its frame loop. React draws panels and never takes part in a frame. [`Session`](../apps/web/src/state/session.ts) stands between them, and [`Studio`](../apps/web/src/state/studio.ts) makes what takes a journey through history: films, books and comparisons.

The **laboratory** ([`apps/web/src/lab`](../apps/web/src/lab)) starts workers of its own, one world in each, to [put a question to many worlds](adr/0018-experiments.md). `npm run ask` uses the same files from a terminal.

[`packages/protocol`](../packages/protocol/src/index.ts) holds every message that crosses between page and worker. Neither side knows more about the other than that file.

## Making a world

A chain of small simulations, each reading what the one before it left behind ([`genesis-worldgen`](../crates/genesis-worldgen/src)):

plates → uplift → erosion → wind and rain → valleys → rivers and lakes → biomes

It takes one to two seconds. The result is called `World`, and never changes unless somebody reshapes the land.

## One day

`Simulation::advance` in [`genesis-sim`](../crates/genesis-sim/src/lib.rs) runs the systems in a fixed order:

| Step         | What happens                                                                                                   | Where            |
| ------------ | -------------------------------------------------------------------------------------------------------------- | ---------------- |
| Settle       | People notice that the land changed: homes under water, new ground                                             | `lib.rs`         |
| Weather      | Warmth, rain, snow and soil water for each region                                                              | `environment.rs` |
| Plants, game | Wild food grows back                                                                                           | `ecology.rs`     |
| Fire         | Burns, spreads downwind, goes out                                                                              | `fires.rs`       |
| Hardship     | Plague spreads and fire hurts those in its way                                                                 | `ordeal.rs`      |
| Places       | Crops grow, stores spoil, prices drift                                                                         | `works.rs`       |
| Roads        | Paths that nobody walks grow over                                                                              | `roads.rs`       |
| Realms       | Once a month: allegiance, tribute, pacts, wars and revolts                                                     | `realms`         |
| People       | Storms take boats. Then one after another: needs rise, the current task goes on, and now and then a new choice | `people`         |

People come last and one at a time, so each sees what those before them did that morning. The one who takes the last berries leaves none for the next.

## One decision

[`mind.rs`](../crates/genesis-sim/src/people/mind.rs) is the heart of the project. Every fourth day, or every day when desperate, a person:

1. **Lists what they could do**: gather, hunt, farm, craft, build, talk, rest, carry goods, explore, or go to one of the places they remember.
2. **Adds up thirteen reasons for each**, such as food, company, effort, danger and home. Needs pull with the square of how bad they are, and character bends the weights.
3. **Does the best of them.** The top three stay in memory with their real numbers, and that is what the page shows when somebody asks why.

What they know may be wrong. A place is remembered as it was on the last visit, or as someone described it. That one restriction is behind most of what is interesting here: trade routes grow from neighbour to neighbour, bands walk to valleys that have since been emptied, and news of a dear market arrives late.

The dead leave a little behind. [`lineage.rs`](../crates/genesis-sim/src/people/lineage.rs) keeps parents and dates for everyone who was ever born, which gives [family trees](adr/0019-lineage.md) and keeps siblings from marrying.

Speech spreads the same way. In [`tongue.rs`](../crates/genesis-sim/src/people/tongue.rs) a child learns from both parents, talk passes words on, and [languages](adr/0020-languages.md) are what an onlooker makes of it.

## Rules that everything leans on

1. **A world is its seed, its settings and its log of commands.** Given those, every machine must produce the same state, bit for bit. So the simulation uses no clock, no unordered collection, and no function whose result depends on the platform. Clippy refuses functions like that.
2. **Random values are looked up, not drawn.** A `Stream` answers "what is the value for this purpose, person and day". A new random choice in one system cannot disturb another.
3. **Whatever changes is in the snapshot.** Each record has one `visit` method that saving, loading and hashing share, so a field cannot be saved and left out of the fingerprint.
4. **Whoever changes the rules raises `ENGINE_VERSION`** and records new fingerprints in [`fixtures`](../fixtures).

## From a day to a picture

About every 80 ms, the worker sends a frame: weather, plants and hazards for each region, and a position and activity for each person. The arrays change hands without being copied again.

- **Land** is one fragment shader over one rectangle ([`terrain`](../packages/renderer/src/terrain)). It reads heights, moisture and biomes from textures and works out light, water, snow, clouds and night for each pixel.
- **People, fields and buildings** are instanced meshes. Each person comes with an old and a new position, and the graphics card moves them between the two. A dozen updates a second look smooth, and no work is done per person in a frame.
- **Towns** are laid out by the page from what the engine says stands there. The layout depends only on the place, so the same town looks the same every time.
- When drawing takes too long, `QualityGovernor` lowers the resolution before anybody notices a stutter.

## Where to put something new

| To add                | Start in                                                                                      |
| --------------------- | --------------------------------------------------------------------------------------------- |
| Something people do   | `Activity` in `record.rs`, then what speaks for it in `mind.rs` and what it does in `work.rs` |
| A good                | `crafts.rs` and `market.rs`                                                                   |
| An idea               | `ideas.rs`                                                                                    |
| A disaster or a brush | `Deed` in `acts.rs`, then `deeds.rs`                                                          |
| A map layer           | `layers.ts` and the shader                                                                    |
| A way to travel       | `sea.rs` for the lanes, then `journey.rs`                                                     |
| A chart               | `analytics.ts`                                                                                |

## How it is tested

- **Properties over many random worlds**: every river runs downhill to the sea, a restored snapshot has the same future, and damaged saves are refused.
- **Fingerprints**: a few worlds must end in exactly the state that is on file, natively and in WebAssembly, also after a detour through a snapshot.
- **Links in the README**: the ones that lead to a day are followed with the real engine, and must end at the fingerprint they carry.
- **Going back and forth**: a timeline is left and entered again at many days and must agree with itself.
- **A real browser**: Playwright takes the tour, reshapes land, branches history, makes a film and compares pictures. The essentials also run on an emulated phone, in Firefox and in WebKit. [axe](https://github.com/dequelabs/axe-core) looks for accessibility problems in every panel and dialog.

The Rust tests reach 97% of the lines in the three engine crates (measured with `cargo llvm-cov` in December 2026). The browser bindings have no Rust tests of their own. The fingerprints in WebAssembly and the browser tests go through them instead.
