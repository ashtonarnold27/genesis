/// <reference lib="webworker" />
import { initSync, WorldBuilder } from '@genesis/engine';
import type { WorldSettings } from '@genesis/protocol';
import type { Question } from './questions.ts';
import { type Ending, runTrial, type Subject } from './trial.ts';

declare const self: DedicatedWorkerGlobalScope;

export type ToTrial =
  /** Compiled once by the page, and shared by all. */
  | { type: 'engine'; module: WebAssembly.Module }
  | { type: 'run'; world: number; seed: string; question: Question; years: number };

export type FromTrial =
  | { type: 'progress'; world: number; done: number }
  | { type: 'end'; world: number; endings: [Ending, Ending] }
  | { type: 'failed'; message: string };

const send = (message: FromTrial, transfer: Transferable[] = []) =>
  self.postMessage(message, transfer);

function build(settings: WorldSettings): Subject {
  const { seed, width, height, plates, land, warmth, rainfall, mountains, islands } = settings;
  const builder = new WorldBuilder(
    seed,
    width,
    height,
    plates,
    land,
    warmth,
    rainfall,
    mountains,
    islands,
  );
  while (!builder.advance());
  return builder.finish();
}

self.onmessage = ({ data }: MessageEvent<ToTrial>) => {
  try {
    if (data.type === 'engine') {
      initSync({ module: data.module });
      return;
    }
    const { world, seed, question, years } = data;
    const endings = runTrial(build, question, seed, years, (done) =>
      send({ type: 'progress', world, done }),
    );
    const buffers = endings.flatMap((end) => [end.years.buffer, end.snapshot.buffer]);
    send({ type: 'end', world, endings }, buffers as ArrayBuffer[]);
  } catch (error) {
    send({ type: 'failed', message: error instanceof Error ? error.message : String(error) });
  }
};
