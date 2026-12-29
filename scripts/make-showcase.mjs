// Lets one world grow old, and packs it for the page to open.
// Usage: npm run showcase -- [seed] [years] [islands] [land]
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { initSync, WorldBuilder } from '../packages/engine/pkg/genesis_wasm.js';

const [seed = 'strait', years = '270', islands = '0.8', land = '0.34'] = process.argv.slice(2);
const settings = { islands: Number(islands), land: Number(land) };
const YEAR = 360;
/** Early summer, when the land looks its best. */
const present = (Number(years) - 1) * YEAR + 100;
/** Days to keep along the way, so that nobody waits long to visit the past. */
const stops = [0.4, 0.6, 0.76, 0.9].map((share) => Math.round((share * present) / YEAR) * YEAR);

initSync({
  module: readFileSync(new URL('../packages/engine/pkg/genesis_wasm_bg.wasm', import.meta.url)),
});
// Otherwise the same numbers as `DEFAULT_SETTINGS` in the protocol.
const builder = new WorldBuilder(seed, 1024, 640, 13, settings.land, 0, 1, 1, settings.islands);
while (!builder.advance());
const engine = builder.finish();

const parts = [...stops, present].map((tick) => {
  engine.advance(tick - engine.tick());
  console.log(`Year ${Math.floor(tick / YEAR) + 1}: ${engine.people().length / 5} people`);
  return { tick, bytes: engine.snapshot() };
});
const header = Buffer.from(
  JSON.stringify({
    seed,
    settings,
    years: Array.from(engine.history()),
    parts: parts.map(({ tick, bytes }) => ({ tick, length: bytes.length })),
  }),
);
const size = Buffer.alloc(4);
size.writeUInt32LE(header.length);
const packed = gzipSync(Buffer.concat([size, header, ...parts.map(({ bytes }) => bytes)]), {
  level: 9,
});
const folder = new URL('../apps/web/public/worlds/', import.meta.url);
mkdirSync(folder, { recursive: true });
writeFileSync(new URL('showcase.bin', folder), packed);
console.log(`Packed ${Math.round(packed.length / 1024)} KB`);
