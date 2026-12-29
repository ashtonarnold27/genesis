import { type Act, DEEDS, YEAR_FIELDS, yearsBy } from '@genesis/protocol';
import { describe, expect, it } from 'vitest';
import { Timeline, type TimeMachine, workBy } from './timeline';

interface State {
  tick: number;
  /** Depends on every earlier day and command, like the real state hash. */
  hash: number;
  warmth: number;
  rainfall: number;
  log: number[];
  history: number[];
}

const mix = (hash: number, value: number) => Math.imul(hash ^ value, 0x01000193) >>> 0;

/** A tiny world with the same rules as the engine: deterministic, forwards only. */
class ToyEngine implements TimeMachine {
  state: State = { tick: 0, hash: 7, warmth: 0, rainfall: 1, log: [], history: [] };
  daysRun = 0;

  tick = () => this.state.tick;
  log = () => Float64Array.from(this.state.log);
  history = () => Uint32Array.from(this.state.history);

  advance(days: number) {
    const { state } = this;
    for (let i = 0; i < days; i++) {
      state.hash = mix(mix(state.hash, state.tick), state.warmth * 8 + state.rainfall * 1000);
      state.tick += 1;
      this.daysRun += 1;
      if (yearsBy(state.tick) * YEAR_FIELDS.length > state.history.length) {
        state.history.push(100 + (state.hash % 50), ...new Array(YEAR_FIELDS.length - 1).fill(0));
      }
    }
  }

  setClimate(warmth: number, rainfall: number) {
    const { state } = this;
    if (state.log.at(-6) === state.tick && state.log.at(-5) === 0) state.log.splice(-6);
    state.log.push(state.tick, 0, warmth, rainfall, 0, 0);
    Object.assign(state, { warmth, rainfall });
  }

  /** Doing it twice, or in another order, makes a different world. */
  act(kind: number, x: number, y: number, radius: number, strength: number) {
    const { state } = this;
    state.log.push(state.tick, kind, x, y, radius, strength);
    state.hash = [kind, x, y, radius, strength * 100].reduce(mix, state.hash);
    return Float32Array.of(1, 2, 3);
  }

  snapshot(): Uint8Array<ArrayBuffer> {
    return new TextEncoder().encode(JSON.stringify(this.state));
  }

  restore(bytes: Uint8Array) {
    this.state = JSON.parse(new TextDecoder().decode(bytes));
  }
}

function arrive(timeline: Timeline) {
  while (timeline.heading !== null) timeline.approach(5);
}

function visit(timeline: Timeline, branch: number, tick: number) {
  timeline.seek(branch, tick);
  arrive(timeline);
}

const snapshotOf = (timeline: Timeline) =>
  JSON.parse(new TextDecoder().decode(timeline.engine.snapshot())) as State;

/** What a branch should be on a day, worked out from its log alone. */
function expected(timeline: Timeline, branch: number, tick: number): State {
  const engine = new ToyEngine();
  const changes = timeline.branches().find((other) => other.id === branch)?.changes ?? [];
  for (const change of changes) {
    if (change.tick > tick) break;
    engine.advance(change.tick - engine.tick());
    if (change.kind === 'climate') engine.setClimate(change.warmth, change.rainfall);
    else {
      const { kind, x, y, radius, strength } = change;
      engine.act(DEEDS.indexOf(kind), x, y, radius, strength);
    }
  }
  engine.advance(tick - engine.tick());
  return engine.state;
}

/** Repeatable random numbers for the test itself. */
function dice(seed: number) {
  let state = seed;
  return (sides: number) => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return Math.floor((state / 2 ** 32) * sides);
  };
}

const meteor: Act = { kind: 'meteor', x: 10, y: 20, radius: 15, strength: 1 };

describe('Timeline', () => {
  it('goes beyond the end of a branch only if it may grow', () => {
    const timeline = new Timeline(new ToyEngine());
    timeline.advance(500);
    timeline.seek(0, 200);
    arrive(timeline);
    timeline.act(meteor);
    timeline.advance(700);
    visit(timeline, 0, 900);
    expect(timeline.engine.tick()).toBe(500);
    timeline.seek(0, 900, true);
    arrive(timeline);
    expect(timeline.engine.tick()).toBe(900);
    expect(timeline.branches().map(({ end }) => end)).toEqual([900, 900]);
    expect(snapshotOf(timeline)).toEqual(expected(timeline, 0, 900));
  });

  it('repeats a history that somebody else has made', () => {
    const first = new Timeline(new ToyEngine());
    first.setClimate(3, 1);
    first.advance(400);
    first.act(meteor);
    first.advance(250);
    first.setClimate(-2, 2);
    first.setClimate(-4, 2);
    first.act({ ...meteor, kind: 'raise' });

    const second = new Timeline(new ToyEngine());
    second.foretell(first.done(), 650);
    expect(second.heading).toBe(650);
    arrive(second);
    expect(snapshotOf(second)).toEqual(snapshotOf(first));
    expect(second.done()).toEqual(first.done());

    // It is a history like any other: its past can be visited and changed.
    visit(second, 0, 300);
    second.setClimate(9, 1);
    expect(second.branch).toBe(1);
    visit(second, 0, 650);
    expect(snapshotOf(second)).toEqual(snapshotOf(first));
  });

  it('reaches every moment of every branch exactly, whatever was done before', () => {
    for (let seed = 1; seed <= 25; seed++) {
      const roll = dice(seed);
      const timeline = new Timeline(new ToyEngine(), null, null, 12_000);
      for (let step = 0; step < 60; step++) {
        const branches = timeline.branches();
        const branch = branches[roll(branches.length)];
        if (!branch) throw new Error('No branches');
        switch (roll(8)) {
          case 0:
          case 1:
            timeline.advance(roll(900));
            break;
          case 2:
            timeline.setClimate(roll(9), roll(3));
            break;
          case 3:
            if (branches.length < 7) timeline.fork();
            break;
          case 4:
            timeline.remove(branch.id);
            arrive(timeline);
            break;
          case 5:
            timeline.mark();
            timeline.act({ ...meteor, x: roll(100) });
            if (roll(2)) timeline.act({ ...meteor, kind: 'raise' });
            break;
          case 6: {
            const could = timeline.canUndo;
            expect(timeline.undo()).toBe(could);
            break;
          }
          default: {
            const tick = roll(branch.end + 1);
            visit(timeline, branch.id, tick);
            expect(timeline.engine.tick()).toBe(tick);
          }
        }
        const here = timeline.engine.tick();
        expect(snapshotOf(timeline)).toEqual(expected(timeline, timeline.branch, here));
      }
    }
  });

  it('repeats the past when time runs on from there', () => {
    const timeline = new Timeline(new ToyEngine());
    timeline.advance(500);
    timeline.setClimate(3, 1);
    timeline.advance(500);
    const present = snapshotOf(timeline);
    visit(timeline, 0, 200);
    timeline.advance(800);
    expect(snapshotOf(timeline)).toEqual(present);
    expect(timeline.branches()).toHaveLength(1);
  });

  it('starts a branch when the past is changed, and leaves the original alone', () => {
    const timeline = new Timeline(new ToyEngine());
    timeline.advance(1000);
    const present = snapshotOf(timeline);
    visit(timeline, 0, 400);
    timeline.setClimate(4, 1);
    // Dragging a slider sends many values on the same day. They are one change.
    timeline.setClimate(5, 1);
    timeline.advance(100);

    const [original, branch] = timeline.branches();
    expect(original).toMatchObject({ end: 1000, changes: [] });
    expect(branch).toMatchObject({ parent: 0, fork: 400, end: 500 });
    expect(branch?.changes).toEqual([{ tick: 400, kind: 'climate', warmth: 5, rainfall: 1 }]);
    visit(timeline, 0, 1000);
    expect(snapshotOf(timeline)).toEqual(present);
  });

  it('changes the present without a branch', () => {
    const timeline = new Timeline(new ToyEngine());
    timeline.advance(10);
    timeline.setClimate(1, 1);
    expect(timeline.branches()).toHaveLength(1);
  });

  it('undoes what was done today, one step at a time', () => {
    const timeline = new Timeline(new ToyEngine());
    timeline.advance(100);
    const before = snapshotOf(timeline);
    timeline.mark();
    timeline.act(meteor);
    const once = snapshotOf(timeline);
    timeline.mark();
    timeline.act({ ...meteor, kind: 'raise' });
    timeline.act({ ...meteor, kind: 'raise', x: 11 });
    expect(timeline.undo()).toBe(true);
    expect(snapshotOf(timeline)).toEqual(once);
    expect(timeline.undo()).toBe(true);
    expect(snapshotOf(timeline)).toEqual(before);
    expect(timeline.undo()).toBe(false);
    expect(timeline.branches()[0]?.changes).toEqual([]);

    // Once a day has passed, it is history.
    timeline.mark();
    timeline.act(meteor);
    timeline.advance(1);
    expect(timeline.undo()).toBe(false);
  });

  it('does not bring back what was undone when time is travelled', () => {
    const timeline = new Timeline(new ToyEngine());
    timeline.advance(700);
    timeline.mark();
    timeline.act(meteor);
    // Coming back to this day takes the state after the act for a keyframe.
    visit(timeline, 0, 10);
    visit(timeline, 0, 700);
    timeline.undo();
    timeline.advance(100);
    visit(timeline, 0, 5);
    visit(timeline, 0, 750);
    expect(snapshotOf(timeline)).toEqual(expected(timeline, 0, 750));
    expect(timeline.branches()[0]?.changes).toEqual([]);
  });

  it('acts on the past in a new branch', () => {
    const timeline = new Timeline(new ToyEngine());
    timeline.advance(1000);
    visit(timeline, 0, 400);
    timeline.mark();
    expect(timeline.act(meteor)).toEqual({ dead: 1, homes: 2, touched: 3 });
    expect(timeline.branches()[0]?.changes).toEqual([]);
    expect(timeline.branches()[1]?.changes).toEqual([{ tick: 400, ...meteor }]);
  });

  it('lets a new destination overtake an old one', () => {
    const timeline = new Timeline(new ToyEngine());
    timeline.advance(5000);
    timeline.seek(0, 4990);
    timeline.approach(5);
    visit(timeline, 0, 17);
    expect(timeline.engine.tick()).toBe(17);
  });

  it('stays within its memory, and keeps every moment close to a keyframe', () => {
    const engine = new ToyEngine();
    const room = 60_000;
    const timeline = new Timeline(engine, null, null, room);
    for (let i = 0; i < 360 * 300; i += 5) timeline.advance(5);
    const { keyframes } = timeline.save(Number.POSITIVE_INFINITY);
    expect(keyframes.reduce((sum, { bytes }) => sum + bytes.length, 0)).toBeLessThan(room);

    // The longest trip is within a small factor of perfectly even spacing.
    let longest = 0;
    for (let tick = 180; tick < engine.tick(); tick += 1777) {
      const before = engine.daysRun;
      visit(timeline, 0, tick);
      longest = Math.max(longest, engine.daysRun - before);
      timeline.advance(1);
      visit(timeline, 0, 360 * 300);
    }
    expect(longest).toBeLessThan((3 * 360 * 300) / keyframes.length);
  }, 30_000);

  it('comes back from a save with all branches', () => {
    const timeline = new Timeline(new ToyEngine());
    timeline.advance(3000);
    visit(timeline, 0, 1500);
    timeline.setClimate(-2, 1);
    timeline.advance(700);
    timeline.rename(1, 'Colder');
    const present = timeline.engine.snapshot();
    const loaded = new Timeline(new ToyEngine(), present, timeline.save(2000));
    expect(loaded.branches()).toEqual(timeline.branches());
    expect(loaded.branch).toBe(1);
    for (const [branch, tick] of [
      [1, 2200],
      [0, 2999],
      [1, 1500],
      [0, 1500],
      [1, 40],
    ] as const) {
      visit(loaded, branch, tick);
      expect(snapshotOf(loaded)).toEqual(expected(timeline, branch, tick));
    }
  });

  it('rebuilds the past of a save that has none', () => {
    const engine = new ToyEngine();
    engine.advance(200);
    engine.setClimate(6, 2);
    engine.advance(2000);
    const loaded = new Timeline(new ToyEngine(), engine.snapshot());
    visit(loaded, 0, 900);
    expect(snapshotOf(loaded)).toEqual(expected(loaded, 0, 900));
    expect(loaded.branches()[0]?.end).toBe(2200);
  });

  it('gets past a damaged keyframe', () => {
    const timeline = new Timeline(new ToyEngine());
    timeline.advance(4000);
    const saved = timeline.save();
    for (const keyframe of saved.keyframes) keyframe.bytes = new Uint8Array([1, 2, 3]);
    const loaded = new Timeline(new ToyEngine(), timeline.engine.snapshot(), saved);
    visit(loaded, 0, 2500);
    expect(snapshotOf(loaded)).toEqual(expected(loaded, 0, 2500));
  });

  it('only forgets branches that nothing grew from', () => {
    const timeline = new Timeline(new ToyEngine());
    timeline.advance(1000);
    visit(timeline, 0, 300);
    timeline.fork();
    timeline.advance(300);
    timeline.fork();
    timeline.advance(10);
    expect(timeline.remove(0)).toBe(false);
    expect(timeline.remove(1)).toBe(false);
    expect(timeline.remove(2)).toBe(true);
    arrive(timeline);
    expect(timeline.branch).toBe(1);
    expect(timeline.engine.tick()).toBe(600);
  });
});

describe('workBy', () => {
  it('adds up everyone who has to live through the days', () => {
    const line = { alive: [100, 200] };
    expect(workBy(line, 300)).toBe(300 * 140 + 300 * 100);
    expect(workBy(line, 660) - workBy(line, 300)).toBe(360 * (140 + 200));
    expect(workBy(line, 700) - workBy(line, 660)).toBe(40 * (140 + 200));
  });
});
