import { readFileSync } from 'node:fs';
import { type Engine, initSync, WorldBuilder } from '@genesis/engine';
import { beforeAll, expect, it } from 'vitest';
import { Timeline } from './engine/timeline';
import { fromMomentLink } from './state/moment-link';

const read = (path: string) => readFileSync(new URL(`../../../${path}`, import.meta.url));

beforeAll(() => {
  initSync({ module: read('packages/engine/pkg/genesis_wasm_bg.wasm') });
});

/** Every link in the README that leads to a day in some world. */
const links = Array.from(
  read('README.md')
    .toString()
    .matchAll(/\/genesis\/(#\S+?day=\S+?)\)/g),
);

it.each(links.map(([, hash = '']) => hash))('%s still leads to the same day', (hash) => {
  const link = fromMomentLink(hash);
  if (!link?.destination) throw new Error('This link cannot be read');
  const { settings, destination } = link;
  const { seed, width, height, plates, land, warmth, rainfall, mountains, islands } = settings;
  const builder = new WorldBuilder(
    ...([seed, width, height, plates, land] as const),
    ...([warmth, rainfall, mountains, islands] as const),
  );
  while (!builder.advance());
  const engine: Engine = builder.finish();
  const timeline = new Timeline(engine);
  timeline.foretell(destination.changes, destination.tick);
  while (timeline.heading !== null) timeline.approach(30);
  engine.refresh();
  // If the rules changed on purpose, put the new fingerprint into the link.
  expect(engine.stateHash()).toBe(destination.hash);
  engine.free();
});
