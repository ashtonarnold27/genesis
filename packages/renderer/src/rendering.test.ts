import { BIOMES } from '@genesis/protocol';
import { describe, expect, it } from 'vitest';
import { BIOME_COLOURS, GROUND, LAYERS, rampColour, rampToGlsl } from './layers';
import { QualityGovernor } from './quality';
import { buildRibbons, RIVER_STRIDE } from './rivers';
import { softenBorders } from './terrain/ground';

describe('layers', () => {
  it('has a colour for every biome', () => {
    expect(GROUND).toHaveLength(BIOMES.length);
    expect(BIOME_COLOURS).toHaveLength(BIOMES.length);
  });

  it('orders every ramp by value', () => {
    for (const { ramp } of LAYERS) {
      const values = ramp?.map((stop) => stop.value) ?? [];
      expect(values).toEqual([...values].sort((a, b) => a - b));
    }
  });

  it('interpolates ramps and clamps their ends', () => {
    const ramp = [
      { value: 0, colour: [0, 0, 0] },
      { value: 10, colour: [100, 200, 50] },
    ] as const;
    expect(rampColour(ramp, 5)).toEqual([50, 100, 25]);
    expect(rampColour(ramp, -5)).toEqual([0, 0, 0]);
    expect(rampColour(ramp, 50)).toEqual([100, 200, 50]);
    expect(rampToGlsl('test', ramp)).toContain('clamp((v - 0.00) / 10.00, 0.0, 1.0)');
  });
});

describe('buildRibbons', () => {
  it('passes through every river point', () => {
    const points = new Float32Array([0, 0, 10, 4, 1, 20, 8, 0, 30]);
    const { vertices, indices } = buildRibbons(points, new Uint32Array([3]));
    const at = (sample: number) => [...vertices.slice(sample * 2 * RIVER_STRIDE).slice(0, 2)];
    expect(at(0)).toEqual([0, 0]);
    expect(at(3)).toEqual([4, 1]);
    expect(at(6)).toEqual([8, 0]);
    expect(Math.max(...indices)).toBe(vertices.length / RIVER_STRIDE - 1);
  });

  it('does not join separate rivers', () => {
    const points = new Float32Array([0, 0, 1, 1, 0, 1, 50, 50, 1, 51, 50, 1]);
    const { indices } = buildRibbons(points, new Uint32Array([2, 2]));
    const verticesPerRiver = 8;
    for (let i = 0; i < indices.length; i += 3) {
      const rivers = [...indices.slice(i, i + 3)].map((v) => Math.floor(v / verticesPerRiver));
      expect(new Set(rivers).size).toBe(1);
    }
  });

  it('ignores rivers with fewer than two points', () => {
    expect(buildRibbons(new Float32Array(3), new Uint32Array([1])).indices).toHaveLength(0);
  });
});

describe('softenBorders', () => {
  it('blends land colours but keeps water out of them', () => {
    const width = 24;
    const biome = new Uint8Array(width * 8).map(
      (_, i) => [0, 5, 7][Math.floor((i % width) / 8)] ?? 0,
    );
    const pixels = new Uint8Array(biome.length * 4);
    for (const [i, b] of biome.entries()) pixels.fill(b === 0 ? 255 : b * 10, i * 4, i * 4 + 4);
    softenBorders(pixels, biome, width, 8);
    const red = (x: number) => pixels[x * 4] ?? 0;
    expect(red(8)).toBeLessThan(60); // The first land cell shows no sea colour.
    expect(red(15)).toBeGreaterThan(52);
    expect(red(15)).toBeLessThan(68);
  });
});

describe('QualityGovernor', () => {
  const feed = (governor: QualityGovernor, ms: number, frames: number) => {
    for (let i = 0; i < frames; i++) governor.record(ms);
  };

  it('lowers the resolution when frames are slow', () => {
    const governor = new QualityGovernor();
    feed(governor, 40, 40);
    expect(governor.renderScale).toBe(0.8);
    feed(governor, 40, 400);
    expect(governor.renderScale).toBe(0.5);
  });

  it('does not return to a level that was already too slow', () => {
    const governor = new QualityGovernor();
    feed(governor, 40, 40);
    feed(governor, 8, 5000);
    expect(governor.renderScale).toBe(0.8);
  });

  it('ignores time spent in a hidden tab', () => {
    const governor = new QualityGovernor();
    for (let visit = 0; visit < 100; visit++) {
      feed(governor, 5000, 1);
      feed(governor, 12, 10);
    }
    expect(governor.renderScale).toBe(1);
  });

  it('reacts within seconds when drawing is extremely slow', () => {
    const governor = new QualityGovernor();
    feed(governor, 800, 10);
    expect(governor.renderScale).toBe(0.5);
  });
});
