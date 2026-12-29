// Measures the WebAssembly engine as a world grows old.
// Usage: npm run measure -- [seed] [years] [islands] [land]
import { readFileSync } from 'node:fs';
import { initSync, WorldBuilder } from '../packages/engine/pkg/genesis_wasm.js';

const [seed = 'aurora', years = '250', islands = '0', land = '0.4'] = process.argv.slice(2);
const wasm = new URL('../packages/engine/pkg/genesis_wasm_bg.wasm', import.meta.url);

/** How long something takes in milliseconds: the median of several goes. */
function median(goes, task) {
  const times = Array.from({ length: goes }, () => {
    const start = performance.now();
    task();
    return performance.now() - start;
  });
  return times.sort((a, b) => a - b)[Math.floor(goes / 2)];
}

const loading = performance.now();
const { memory } = initSync({ module: readFileSync(wasm) });
console.log(`Load the engine: ${Math.round(performance.now() - loading)} ms`);

const building = performance.now();
const builder = new WorldBuilder(seed, 1024, 640, 13, Number(land), 0, 1, 1, Number(islands));
while (!builder.advance());
const engine = builder.finish();
console.log(`Generate "${seed}": ${Math.round(performance.now() - building)} ms\n`);

/** Everything the worker sends to the page, with and without the slower parts. */
const frame = () => [
  engine.weather(),
  engine.life(),
  engine.hazards(),
  engine.spells(),
  engine.people(),
  engine.sites(),
];
const map = () => [engine.roadPoints(), engine.roadLengths(), engine.roadFreight()];
const realms = () => [JSON.parse(engine.realms()), JSON.parse(engine.annals())];

const YEAR = 360;
/** Places from the end of `YEAR_FIELDS` in the protocol. */
const SETTLEMENTS = 7;
const rows = [];
for (let year = 10; year <= Number(years); year += year < 50 ? 40 : 50) {
  engine.advance(YEAR * year - engine.tick() - 2 * YEAR);
  const pace = median(2, () => engine.advance(YEAR));
  const people = engine.people().length / 5;
  let snapshot = new Uint8Array();
  rows.push({
    Year: year,
    People: people,
    Villages: engine.history().at(-SETTLEMENTS),
    'ms per year': Math.round(pace),
    'ns per person and day': Math.round((pace * 1e6) / YEAR / people),
    'Frame, ms': Number(median(9, frame).toFixed(2)),
    'Roads and realms, ms': Number(median(9, () => [map(), realms()]).toFixed(2)),
    'Save, ms': Number(
      median(5, () => {
        snapshot = engine.snapshot();
      }).toFixed(2),
    ),
    'Save, KB': Math.round(snapshot.length / 1024),
    'Memory, MB': Math.round(memory.buffer.byteLength / 2 ** 20),
  });
}
console.table(rows);
