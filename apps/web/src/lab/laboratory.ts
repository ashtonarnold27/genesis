import wasmUrl from '@genesis/engine/wasm?url';
import { type Question, seedOf } from './questions.ts';
import type { Ending } from './trial.ts';
import type { FromTrial, ToTrial } from './worker.ts';

export interface LabEvents {
  onProgress(world: number, done: number): void;
  onEnd(world: number, endings: [Ending, Ending]): void;
  onFailure(message: string): void;
}

/** Each worker has an engine of its own, which takes about 80 MB. */
const MOST_WORKERS = 6;
const MOST_WORKERS_ON_SMALL_DEVICES = 2;

/** How many worlds can be lived at once without the page feeling it. */
export function workersFor(cores: number, gigabytes: number | undefined): number {
  const most = (gigabytes ?? 8) <= 4 ? MOST_WORKERS_ON_SMALL_DEVICES : MOST_WORKERS;
  // One core is left to the page and the world on the map.
  return Math.max(1, Math.min(most, cores - 1));
}

/**
 * Runs many worlds at once, each in a worker of its own.
 *
 * One world cannot be split between threads without shared memory. Many worlds
 * can, because they have nothing to say to each other. Whoever is done takes
 * the next world from the list, so slow worlds hold nobody up.
 */
export class Laboratory {
  #workers: Worker[] = [];
  #module: Promise<WebAssembly.Module> | null = null;
  /** Raised by each experiment, so that an overtaken one never starts. */
  #turn = 0;

  async run(
    question: Question,
    { first, count: worlds }: { first: number; count: number },
    years: number,
    events: LabEvents,
    size = workersFor(
      navigator.hardwareConcurrency,
      (navigator as { deviceMemory?: number }).deviceMemory,
    ),
  ): Promise<void> {
    this.stop();
    const turn = this.#turn;
    this.#module ??= fetch(wasmUrl)
      .then((response) => response.arrayBuffer())
      .then((bytes) => WebAssembly.compile(bytes));
    let module: WebAssembly.Module;
    try {
      module = await this.#module;
    } catch (error) {
      this.#module = null;
      if (turn === this.#turn) events.onFailure(String(error));
      return;
    }
    if (turn !== this.#turn) return;

    let next = 0;
    let unfinished = worlds;
    const fail = (message: string) => {
      this.stop();
      events.onFailure(message);
    };
    const hire = () => {
      const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
      const tell = (message: ToTrial) => worker.postMessage(message);
      const assign = () => {
        if (next < worlds) {
          tell({ type: 'run', world: next, seed: seedOf(first + next), question, years });
          next += 1;
        } else worker.terminate();
      };
      worker.onmessage = ({ data }: MessageEvent<FromTrial>) => {
        if (data.type === 'progress') events.onProgress(data.world, data.done);
        else if (data.type === 'failed') fail(data.message);
        else {
          unfinished -= 1;
          assign();
          if (unfinished === 0) this.stop();
          events.onEnd(data.world, data.endings);
        }
      };
      worker.onerror = (event) => fail(event.message || 'A worker could not start.');
      tell({ type: 'engine', module });
      assign();
      return worker;
    };
    this.#workers = Array.from({ length: Math.min(size, worlds) }, hire);
  }

  stop(): void {
    this.#turn += 1;
    for (const worker of this.#workers) worker.terminate();
    this.#workers = [];
  }
}
