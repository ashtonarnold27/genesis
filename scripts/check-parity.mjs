// Runs the WebAssembly engine against the fingerprints recorded natively.
import { readFileSync } from 'node:fs';
import { initSync, WorldBuilder } from '../packages/engine/pkg/genesis_wasm.js';

const here = (path) => new URL(path, import.meta.url);
initSync({ module: readFileSync(here('../packages/engine/pkg/genesis_wasm_bg.wasm')) });

const linesOf = (name) => {
  const text = readFileSync(here(`../fixtures/${name}.txt`), 'utf8');
  return text
    .trim()
    .split('\n')
    .map((line) => line.split(' '));
};
/** Builds a world with the settings of `WorldParams::new` in the engine. */
const build = (seed) => {
  const builder = new WorldBuilder(seed, 1024, 640, 13, 0.4, 0, 1, 1);
  while (!builder.advance());
  return builder.finish();
};

let failed = false;
const report = (same, text) => {
  failed ||= !same;
  console.log(`${same ? 'same  ' : 'DIFFER'} ${text}`);
};

for (const [seed, days, world, state] of linesOf('golden')) {
  const start = performance.now();
  const engine = build(seed);
  const generated = performance.now();
  // Going back halfway and living the rest again must end in the same place.
  const half = Math.floor(Number(days) / 2);
  engine.advance(half);
  const keyframe = engine.snapshot();
  engine.advance(Number(days) - half);
  const first = engine.stateHash();
  engine.restore(keyframe);
  engine.advance(Number(days) - half);
  const same = engine.worldHash() === world && first === state && engine.stateHash() === state;
  report(same, `${seed} (${Math.round(generated - start)} ms to generate)`);
  engine.free();
}

/** `upheaval` in crates/genesis-cli/src/main.rs, step by step. */
const DEEDS = 15;
for (const [seed, days, land, state] of linesOf('upheaval')) {
  const engine = build(seed);
  const pause = Math.floor(Number(days) / (DEEDS + 1));
  let longest = 0;
  for (let deed = 1; deed <= DEEDS; deed++) {
    engine.advance(pause);
    const start = performance.now();
    engine.act(deed, 64 + ((deed * 397) % 896), 64 + ((deed * 211) % 512), 8 + 2 * deed, 0.75);
    engine.refresh();
    longest = Math.max(longest, performance.now() - start);
    // Undoing and doing again takes the state through a snapshot.
    engine.restore(engine.snapshot());
  }
  engine.advance(Number(days) - pause * DEEDS);
  const same = engine.landKey() === land && engine.stateHash() === state;
  report(same, `${seed}, with every deed done (at most ${Math.round(longest)} ms for one)`);
  engine.free();
}
process.exit(failed ? 1 : 0);
