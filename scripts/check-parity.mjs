// Runs the WebAssembly engine against the fingerprints recorded natively.
import { readFileSync } from 'node:fs';
import { initSync, WorldBuilder } from '../packages/engine/pkg/genesis_wasm.js';

const here = (path) => new URL(path, import.meta.url);
initSync({ module: readFileSync(here('../packages/engine/pkg/genesis_wasm_bg.wasm')) });

let failed = false;
for (const line of readFileSync(here('../fixtures/golden.txt'), 'utf8').trim().split('\n')) {
  const [seed, days, world, state] = line.split(' ');
  const start = performance.now();
  // These match WorldParams::new in crates/genesis-worldgen/src/params.rs.
  const builder = new WorldBuilder(seed, 1024, 640, 13, 0.4, 0, 1, 1);
  while (!builder.advance());
  const generated = performance.now();
  const engine = builder.finish();
  // Going back halfway and living the rest again must end in the same place.
  const half = Math.floor(Number(days) / 2);
  engine.advance(half);
  const keyframe = engine.snapshot();
  engine.advance(Number(days) - half);
  const first = engine.stateHash();
  engine.restore(keyframe);
  engine.advance(Number(days) - half);
  const same = engine.worldHash() === world && first === state && engine.stateHash() === state;
  failed ||= !same;
  console.log(
    `${same ? 'same  ' : 'DIFFER'} ${seed} (${Math.round(generated - start)} ms to generate)`,
  );
  engine.free();
}
process.exit(failed ? 1 : 0);
