import { describe, expect, it } from 'vitest';
import { planFilm } from './plan';
import { toWebM } from './webm';

describe('planning a film', () => {
  it('shows the seasons of a short history', () => {
    const { ticks, pace } = planFilm(0, 40 * 360);
    expect(pace).toBe(30);
    expect(ticks.length).toBe(40 * 12 + 1);
    expect([ticks[0], ticks.at(-1)]).toEqual([0, 14_400]);
  });

  it('shows one day of each year of a long one', () => {
    const { ticks, pace } = planFilm(0, 270 * 360);
    const between = ticks.slice(1, -1);
    expect(between.every((day) => day % 360 === 100)).toBe(true);
    expect(ticks.length / pace).toBeLessThan(28);
    expect(planFilm(0, 5000 * 360).ticks.length / 30).toBeLessThan(26);
  });

  it('never goes back in time', () => {
    for (const last of [1, 30, 361, 9_000, 200_000]) {
      const { ticks } = planFilm(0, last);
      expect(ticks.every((day, i) => i === 0 || day >= (ticks[i - 1] ?? 0))).toBe(true);
      expect(ticks.at(-1)).toBe(last);
    }
  });
});

describe('a WebM file', () => {
  const block = (time: number, key: boolean) => ({
    time,
    key,
    bytes: new Uint8Array([time & 255]),
  });
  const file = toWebM({ codec: 'V_VP8', width: 640, height: 400, duration: 200 }, [
    block(0, true),
    block(50, false),
    block(100, true),
    block(150, false),
  ]);
  const at = (...bytes: number[]) =>
    file.findIndex((_, i) => bytes.every((byte, k) => file[i + k] === byte));

  it('begins like one, and says how long it is', () => {
    expect([...file.subarray(0, 4)]).toEqual([0x1a, 0x45, 0xdf, 0xa3]);
    const segment = at(0x18, 0x53, 0x80, 0x67);
    const size = new DataView(file.buffer).getUint32(segment + 8);
    expect(segment + 12 + size).toBe(file.length);
  });

  it('knows where every part begins', () => {
    const inside = at(0x18, 0x53, 0x80, 0x67) + 12;
    const starts: number[] = [];
    for (let i = 0; i < file.length; i++) {
      // The position of a cluster: element, size of eight, and the number.
      if (file[i] === 0xf1 && file[i + 1] === 0x01 && file[i + 8] === 8) {
        starts.push(new DataView(file.buffer).getUint32(i + 13));
      }
    }
    expect(starts.length).toBe(2);
    for (const start of starts) {
      expect([...file.subarray(inside + start, inside + start + 4)]).toEqual([
        0x1f, 0x43, 0xb6, 0x75,
      ]);
    }
  });
});
