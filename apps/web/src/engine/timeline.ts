import {
  type Branch,
  type ClimateChange,
  DAYS_PER_YEAR,
  type SavedTimeline,
  YEAR_FIELDS,
  yearEnd,
  yearsBy,
} from '@genesis/protocol';

/** The parts of the engine that time travel needs. */
export interface TimeMachine {
  tick(): number;
  advance(days: number): void;
  setClimate(warmth: number, rainfall: number): void;
  snapshot(): Uint8Array;
  restore(bytes: Uint8Array): void;
  /** `day, warmth, rainfall` for each command so far. */
  log(): Float64Array;
  /** See `YEAR_FIELDS`. */
  history(): Uint32Array;
}

interface Keyframe {
  tick: number;
  bytes: Uint8Array<ArrayBuffer>;
}

/** A branch with its keyframes, ordered by day. The first is never dropped. */
interface Line extends Branch {
  keyframes: Keyframe[];
}

/**
 * Work is counted in person-days. A day costs about as much for the weather and
 * the land as for this many people.
 */
const LAND = 140;
/** Work between keyframes while there is room: about a fifth of a second. */
const SPACING = 150_000;
/** Memory for keyframes. Hundreds of them fit while a world is young. */
const ROOM = 128 * 1024 * 1024;
/** The share of them that goes into a save. */
const SAVED_ROOM = 16 * 1024 * 1024;

/**
 * Every line of history of one world, and the way to any moment in it.
 *
 * The engine only runs forwards. To reach an earlier day, this restores the
 * nearest keyframe before it and simulates the rest again, repeating each
 * recorded command on its day. Determinism makes the result exact, so keyframes
 * are only a cache: where they lie affects speed, never what is seen.
 */
export class Timeline {
  #lines = new Map<number, Line>();
  #line: Line;
  #heading: number | null = null;
  /** Index of the first change that still lies ahead. */
  #ahead = 0;
  #spacing = SPACING;
  #revision = 0;

  /**
   * Takes over an engine that stands at day 0. `present` is a snapshot to
   * continue from, and `saved` is the history that came with it. Without
   * `saved`, the past is rebuilt from the snapshot's own command log.
   */
  constructor(
    readonly engine: TimeMachine,
    present: Uint8Array | null = null,
    saved: SavedTimeline | null = null,
    readonly room = ROOM,
  ) {
    const origin = this.#capture();
    if (present) engine.restore(present);

    const first: Line = {
      id: 0,
      parent: null,
      fork: 0,
      end: engine.tick(),
      name: null,
      changes: readLog(engine),
      alive: readAlive(engine),
      keyframes: [origin],
    };
    for (const branch of saved?.branches ?? [first]) {
      this.#lines.set(branch.id, { ...branch, keyframes: branch.id === 0 ? [origin] : [] });
    }
    for (const { branch, tick, bytes } of saved?.keyframes ?? []) {
      if (tick > 0 || branch !== 0) this.#lines.get(branch)?.keyframes.push({ tick, bytes });
    }
    this.#line = this.#lines.get(saved?.current ?? 0) ?? this.#root();
    this.#settle();
    this.#keep();
  }

  /** The branch being watched. */
  get branch(): number {
    return this.#line.id;
  }

  /** The day being travelled to, or null when not travelling. */
  get heading(): number | null {
    return this.#heading;
  }

  /** Rises when a branch changes shape, completes a year or is left. */
  get revision(): number {
    return this.#revision;
  }

  branches(): Branch[] {
    return Array.from(this.#lines.values(), describe);
  }

  /** Lets time pass. In the past, this repeats what happened. */
  advance(days: number): void {
    const line = this.#line;
    let left = days;
    while (left > 0) {
      const now = this.engine.tick();
      const next = line.changes[this.#ahead]?.tick ?? Number.POSITIVE_INFINITY;
      const step = Math.min(left, next - now);
      this.engine.advance(step);
      left -= step;
      this.#settle();
    }

    const now = this.engine.tick();
    if (now > line.end) {
      line.end = now;
      if (yearsBy(now) > line.alive.length) {
        line.alive = readAlive(this.engine);
        this.#revision += 1;
      }
    }
    this.#keep();
  }

  /**
   * Changes the climate from today on. In the past this first starts a branch,
   * so what happened after today is kept.
   */
  setClimate(warmth: number, rainfall: number): void {
    if (this.engine.tick() < this.#line.end) this.fork();
    this.engine.setClimate(warmth, rainfall);
    this.#line.changes = readLog(this.engine);
    this.#ahead = this.#line.changes.length;
    this.#revision += 1;
  }

  /** Starts a branch today and moves to it. */
  fork(): void {
    const tick = this.engine.tick();
    const parent = this.#ownerOf(this.#line, tick);
    const line: Line = {
      id: Math.max(...this.#lines.keys()) + 1,
      parent: parent.id,
      fork: tick,
      end: tick,
      name: null,
      changes: readLog(this.engine),
      alive: parent.alive.slice(0, yearsBy(tick)),
      keyframes: [this.#capture()],
    };
    this.#lines.set(line.id, line);
    this.#line = line;
    this.#heading = null;
    this.#ahead = line.changes.length;
    this.#revision += 1;
  }

  rename(id: number, name: string | null): void {
    const line = this.#lines.get(id);
    if (!line) return;
    line.name = name;
    this.#revision += 1;
  }

  /**
   * Forgets a branch. The first one stays, and so does any that others grew
   * from. Someone watching the forgotten branch lands on its parent.
   */
  remove(id: number): boolean {
    const line = this.#lines.get(id);
    if (!line || line.parent === null) return false;
    if ([...this.#lines.values()].some((other) => other.parent === id)) return false;
    if (this.#line === line) this.seek(line.parent, this.engine.tick());
    this.#lines.delete(id);
    this.#spacing = SPACING;
    this.#revision += 1;
    return true;
  }

  /**
   * Sets off for a day of a branch. The engine jumps to the best starting point
   * at once. If `heading` is then not null, call `approach` until it is.
   */
  seek(id: number, day: number): void {
    const line = this.#lines.get(id);
    if (!line) return;
    const target = Math.min(line.end, Math.max(0, Math.round(day)));
    const now = this.engine.tick();
    // Until now nobody had to be told how far this branch reaches.
    if (now === this.#line.end) this.#revision += 1;
    let start = this.#before(line, target);
    // Going on from here is best when no keyframe lies between here and there.
    const onTheWay = now <= target && (line === this.#line || now < this.#shared(line, this.#line));
    if (!onTheWay || start.keyframe.tick > now) {
      while (!this.#restore(start.keyframe)) {
        // A damaged keyframe only costs time: an earlier one will do.
        start.line.keyframes = start.line.keyframes.filter((other) => other !== start.keyframe);
        start = this.#before(line, target);
      }
    }
    this.#line = line;
    this.#settle();
    this.#heading = this.engine.tick() < target ? target : null;
  }

  /** Travels on for at most this many days. */
  approach(days: number): void {
    if (this.#heading === null) return;
    this.advance(Math.min(days, this.#heading - this.engine.tick()));
    if (this.engine.tick() >= this.#heading) this.#heading = null;
  }

  /** Everything except the present state, which the engine's snapshot holds. */
  save(room = SAVED_ROOM): SavedTimeline {
    const lines = Array.from(this.#lines.values(), (line) => ({
      ...line,
      keyframes: [...line.keyframes],
    }));
    thin(lines, room);
    return {
      current: this.#line.id,
      branches: lines.map(describe),
      keyframes: lines.flatMap(({ id, keyframes }) =>
        // Day 0 of the world comes back with the geography.
        keyframes.flatMap((keyframe) =>
          id === 0 && keyframe.tick === 0 ? [] : [{ branch: id, ...keyframe }],
        ),
      ),
    };
  }

  #root(): Line {
    const root = this.#lines.get(0);
    if (!root) throw new Error('This world has no history');
    return root;
  }

  #parent(line: Line): Line {
    return (line.parent === null ? undefined : this.#lines.get(line.parent)) ?? this.#root();
  }

  /** The branch on which a day of this line first happened. */
  #ownerOf(line: Line, tick: number): Line {
    let owner = line;
    while (owner.parent !== null && tick < owner.fork) owner = this.#parent(owner);
    return owner;
  }

  /** Two lines are the same on every day before this one. */
  #shared(a: Line, b: Line): number {
    const reach = new Map<Line, number>();
    let until = Number.POSITIVE_INFINITY;
    for (let line = a; ; line = this.#parent(line)) {
      reach.set(line, until);
      if (line.parent === null) break;
      until = Math.min(until, line.fork);
    }
    until = Number.POSITIVE_INFINITY;
    for (let line = b; ; line = this.#parent(line)) {
      const other = reach.get(line);
      if (other !== undefined) return Math.min(until, other);
      until = Math.min(until, line.fork);
    }
  }

  /** The last keyframe of a line up to a day. */
  #before(line: Line, tick: number): { line: Line; keyframe: Keyframe } {
    let limit = tick;
    for (let owner = line; ; owner = this.#parent(owner)) {
      const keyframe = owner.keyframes.findLast((other) => other.tick <= limit);
      if (keyframe) return { line: owner, keyframe };
      if (owner.parent === null) throw new Error('The beginning of this world is missing');
      // On the day of the fork itself, the parent may already differ.
      limit = Math.min(limit, owner.fork - 1);
    }
  }

  #restore({ bytes }: Keyframe): boolean {
    try {
      this.engine.restore(bytes);
      return true;
    } catch {
      return false;
    }
  }

  /** Applies today's recorded changes. Doing it twice makes no difference. */
  #settle(): void {
    const { changes } = this.#line;
    const now = this.engine.tick();
    const ahead = changes.findIndex((change) => change.tick > now);
    this.#ahead = ahead < 0 ? changes.length : ahead;
    const last = changes[this.#ahead - 1];
    if (last?.tick === now) this.engine.setClimate(last.warmth, last.rainfall);
  }

  #capture(): Keyframe {
    const bytes = this.engine.snapshot() as Uint8Array<ArrayBuffer>;
    return { tick: this.engine.tick(), bytes };
  }

  /** Takes a keyframe if this day is far from the others. */
  #keep(): void {
    const now = this.engine.tick();
    const line = this.#ownerOf(this.#line, now);
    const { keyframes } = line;
    const index = keyframes.findLastIndex((other) => other.tick <= now) + 1;
    const [before, after] = [keyframes[index - 1], keyframes[index]];
    const work = workBy(line, now);
    if (before && work - workBy(line, before.tick) < this.#spacing) return;
    if (after && workBy(line, after.tick) - work < this.#spacing / 2) return;
    keyframes.splice(index, 0, this.#capture());
    // Spreading out new keyframes as well avoids taking many only to drop them.
    const widest = thin([...this.#lines.values()], this.room);
    this.#spacing = Math.max(this.#spacing, widest * 0.75);
  }
}

/**
 * Work needed to simulate a line up to a day, in person-days. It is estimated
 * from the population and not from a clock, so it is known for loaded worlds
 * and is the same on every machine.
 */
export function workBy({ alive }: Pick<Branch, 'alive'>, tick: number): number {
  const years = yearsBy(tick);
  let people = 0;
  for (let year = 0; year < years; year++) {
    people += (alive[year] ?? 0) * (year === 0 ? yearEnd(0) : DAYS_PER_YEAR);
  }
  const rest = tick - (years === 0 ? 0 : yearEnd(years - 1));
  people += (alive[years] ?? alive.at(-1) ?? 0) * rest;
  return LAND * tick + people;
}

/**
 * Drops keyframes until they fit, each time the one whose loss leaves the least
 * work to repeat. That keeps every moment about equally quick to reach. The
 * first and last of each line stay. Returns the widest gap this made.
 */
function thin(lines: Line[], room: number): number {
  const sizeOf = ({ keyframes }: Line) => keyframes.reduce((sum, k) => sum + k.bytes.length, 0);
  let size = lines.reduce((sum, line) => sum + sizeOf(line), 0);
  let widest = 0;
  while (size > room) {
    let best: { line: Line; index: number; gap: number } | null = null;
    for (const line of lines) {
      const work = line.keyframes.map(({ tick }) => workBy(line, tick));
      for (let index = 1; index < work.length - 1; index++) {
        const gap = (work[index + 1] ?? 0) - (work[index - 1] ?? 0);
        if (!best || gap < best.gap) best = { line, index, gap };
      }
    }
    if (!best) break;
    const [dropped] = best.line.keyframes.splice(best.index, 1);
    size -= dropped?.bytes.length ?? 0;
    widest = Math.max(widest, best.gap);
  }
  return widest;
}

function describe({ id, parent, fork, end, name, changes, alive }: Branch): Branch {
  return { id, parent, fork, end, name, changes, alive };
}

function readLog(engine: TimeMachine): ClimateChange[] {
  const log = engine.log();
  return Array.from({ length: log.length / 3 }, (_, i) => ({
    tick: log[i * 3] ?? 0,
    warmth: log[i * 3 + 1] ?? 0,
    rainfall: log[i * 3 + 2] ?? 1,
  }));
}

function readAlive(engine: TimeMachine): number[] {
  const history = engine.history();
  const width = YEAR_FIELDS.length;
  const at = YEAR_FIELDS.indexOf('alive');
  return Array.from({ length: history.length / width }, (_, i) => history[i * width + at] ?? 0);
}
