/** Longest stretch of simulation between looks at the message queue. */
const BUDGET_MS = 45;
const BATCH_DAYS = 5;

export interface Steppable {
  advance(days: number): void;
}

/**
 * Turns real time into simulated days.
 *
 * If the machine cannot keep up, time runs slower instead of building up a
 * backlog that would freeze the worker. How time is sliced never affects
 * results: the engine only ever sees whole days.
 */
export class Pacer {
  daysPerSecond = 0;
  #last: number | null = null;
  #owed = 0;

  reset(): void {
    this.#last = null;
    this.#owed = 0;
  }

  /** Runs the days that are due. Returns true if any were simulated. */
  run(engine: Steppable, now: number, clock: () => number): boolean {
    const elapsed = this.#last === null ? 0 : Math.min(now - this.#last, 250);
    this.#last = now;
    if (this.daysPerSecond <= 0) {
      this.#owed = 0;
      return false;
    }
    this.#owed += (elapsed / 1000) * this.daysPerSecond;
    let due = Math.floor(this.#owed);
    if (due === 0) return false;
    this.#owed -= due;

    const deadline = clock() + BUDGET_MS;
    while (due > 0) {
      const days = Math.min(due, BATCH_DAYS);
      engine.advance(days);
      due -= days;
      if (clock() >= deadline) break;
    }
    return true;
  }
}
