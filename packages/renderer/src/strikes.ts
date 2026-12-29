import type { Act, Deed } from '@genesis/protocol';

type Rgb = readonly [number, number, number];

/** Kinds that the terrain shader draws in their own way. */
const KINDS: Partial<Record<Deed, number>> = { meteor: 1, quake: 2, eruption: 3 };
/** Everything else is a ring of light in one of these colours. */
const PULSES: Partial<Record<Deed, Rgb>> = {
  fire: [1, 0.42, 0.16],
  plague: [0.66, 0.36, 0.82],
  rains: [0.42, 0.62, 0.86],
  drought: [0.92, 0.72, 0.4],
  frost: [0.78, 0.9, 1],
  bounty: [0.5, 0.86, 0.46],
  arrival: [0.94, 0.7, 0.35],
};
const SECONDS = 10;
/** How far the ground shakes, in pixels. */
const SHAKE: Partial<Record<Deed, number>> = { meteor: 9, quake: 7, eruption: 4 };

/**
 * The first seconds after an act, for the shader to draw.
 *
 * These run on the clock of the person watching. A meteor would otherwise be
 * over within one frame when years pass in a second.
 */
export class Strikes {
  static readonly MOST = 4;
  /** `x, y, radius, seconds since` for each. Less than zero means none. */
  readonly at = new Float32Array(Strikes.MOST * 4).fill(-1);
  /** `red, green, blue, kind` for each. */
  readonly kind = new Float32Array(Strikes.MOST * 4);
  #shakes = new Float32Array(Strikes.MOST);
  #next = 0;

  add({ kind, x, y, radius, strength }: Act): void {
    const pulse = PULSES[kind];
    const own = KINDS[kind];
    if (!pulse && !own) return;
    const slot = this.#next;
    this.#next = (slot + 1) % Strikes.MOST;
    this.at.set([x, y, radius, 0], slot * 4);
    this.kind.set([...(pulse ?? [0, 0, 0]), own ?? 0], slot * 4);
    this.#shakes[slot] = (SHAKE[kind] ?? 0) * strength;
  }

  clear(): void {
    this.at.fill(-1);
  }

  update(seconds: number): void {
    for (let i = 3; i < this.at.length; i += 4) {
      const age = this.at[i] ?? -1;
      if (age >= 0) this.at[i] = age + seconds > SECONDS ? -1 : age + seconds;
    }
  }

  /** How far the picture is from where it should be, in pixels. */
  shake(): [x: number, y: number] {
    let [x, y] = [0, 0];
    this.#shakes.forEach((strength, i) => {
      const age = this.at[i * 4 + 3] ?? -1;
      if (age < 0 || age > 2) return;
      const force = strength * Math.exp(-3 * age);
      x += force * Math.sin(age * 71);
      y += force * Math.sin(age * 53 + 1);
    });
    return [x, y];
  }
}
