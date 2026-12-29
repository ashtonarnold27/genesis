// Puts a question to many worlds, as the page does, and prints what came out.
// Usage: npm run ask -- [question|all] [worlds] [years] [first]
// With `first`, it skips that many worlds: a retest needs worlds that had no part
// in the first answer.
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { isMainThread, parentPort, Worker } from 'node:worker_threads';
import { OUTCOMES } from '../apps/web/src/lab/outcomes.ts';
import { QUESTIONS, seedOf } from '../apps/web/src/lab/questions.ts';
import { compare, correct } from '../apps/web/src/lab/statistics.ts';
import { runTrial } from '../apps/web/src/lab/trial.ts';
import { readYears } from '../apps/web/src/state/analytics.ts';
import { initSync, WorldBuilder } from '../packages/engine/pkg/genesis_wasm.js';

if (isMainThread) await main();
else {
  const wasm = new URL('../packages/engine/pkg/genesis_wasm_bg.wasm', import.meta.url);
  initSync({ module: readFileSync(wasm) });
  parentPort.on('message', ({ id, world, years }) => {
    const question = QUESTIONS.find((one) => one.id === id);
    const endings = runTrial(build, question, seedOf(world), years);
    parentPort.postMessage(endings.map((end) => end.years));
  });
}

function build(s) {
  const { seed, width, height, plates, land, warmth, rainfall, mountains, islands } = s;
  const shape = [plates, land, warmth, rainfall, mountains, islands];
  const builder = new WorldBuilder(seed, width, height, ...shape);
  while (!builder.advance());
  return builder.finish();
}

async function main() {
  const [id = 'all', worlds = '24', years = '100', first = '0'] = process.argv.slice(2);
  const asked = QUESTIONS.filter((question) => id === 'all' || question.id === id);
  // Some questions only split history in year 30.
  if (asked.length === 0 || !(Number(worlds) >= 2 && Number(years) > 30 && Number(first) >= 0)) {
    console.error(
      `Usage: npm run ask -- [${QUESTIONS.map((one) => one.id).join('|')}|all] [worlds] [years, over 30] [first]`,
    );
    process.exit(1);
  }
  const workers = Array.from(
    { length: availableParallelism() },
    () => new Worker(new URL(import.meta.url)),
  );
  for (const question of asked) {
    const pairs = await askAll(workers, question.id, Number(worlds), Number(years), Number(first));
    console.log(`\n${question.ask} ${worlds} worlds from ${Number(first) + 1}, ${years} years.`);
    const found = OUTCOMES.map(({ of }) =>
      compare(pairs.map(([a, b]) => [of(readYears(a)), of(readYears(b))])),
    );
    const chances = correct(found.map((one) => one?.p ?? 1));
    const [a, b] = question.arms.map(({ name }) => name);
    console.table(
      Object.fromEntries(
        OUTCOMES.map(({ title }, i) => {
          const round = (value) => Number(value?.toPrecision(3));
          const { a: first, b: second, shift, low, high, p } = found[i] ?? {};
          return [
            title,
            {
              [a]: round(first),
              [b]: round(second),
              Shift: round(shift),
              From: round(low),
              To: round(high),
              Chance: round(p),
              Corrected: round(chances[i]),
            },
          ];
        }),
      ),
    );
  }
  for (const worker of workers) worker.terminate();
}

/** Whoever is done takes the next world. */
async function askAll(workers, id, worlds, years, first) {
  const pairs = [];
  let next = 0;
  await Promise.all(
    workers.map(async (worker) => {
      while (next < worlds) {
        const world = next++;
        worker.postMessage({ id, world: first + world, years });
        [pairs[world]] = await once(worker, 'message');
      }
    }),
  );
  return pairs;
}
