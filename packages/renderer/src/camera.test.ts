import { beforeEach, describe, expect, it } from 'vitest';
import { Camera } from './camera';

describe('Camera', () => {
  let camera: Camera;
  beforeEach(() => {
    camera = new Camera(1024, 640);
    camera.resize({ width: 1000, height: 800 });
    camera.moveTo(500, 300, 4);
  });

  const settle = () => {
    for (let i = 0; i < 600 && camera.update(1 / 60); i++);
  };

  it('converts between screen and world and back', () => {
    const screen = { x: 123, y: 456 };
    const back = camera.toScreen(camera.toWorld(screen));
    expect(back.x).toBeCloseTo(screen.x);
    expect(back.y).toBeCloseTo(screen.y);
  });

  it('keeps the point under the cursor still while zooming', () => {
    const cursor = { x: 700, y: 250 };
    const before = camera.toWorld(cursor);
    camera.zoomAt(cursor, 3);
    for (let i = 0; i < 5; i++) {
      camera.update(1 / 60);
      expect(camera.toWorld(cursor).x).toBeCloseTo(before.x, 3);
      expect(camera.toWorld(cursor).y).toBeCloseTo(before.y, 3);
    }
    settle();
    expect(camera.scale).toBeCloseTo(12);
  });

  it('follows two fingers without falling behind', () => {
    const middle = { x: 400, y: 300 };
    const held = camera.toWorld(middle);
    for (let i = 0; i < 10; i++) camera.pinch(0, 0, middle, 1.1);
    expect(camera.scale).toBeCloseTo(4 * 1.1 ** 10, 3);
    expect(camera.toWorld(middle).x).toBeCloseTo(held.x, 3);
    settle();
    expect(camera.scale).toBeCloseTo(4 * 1.1 ** 10, 3);
  });

  it('fits the map clear of panels', () => {
    const covered = { left: 200, top: 80, right: 150, bottom: 160 };
    camera.fit(covered);
    camera.update(1 / 60);
    const [first, last] = [camera.toScreen({ x: 0, y: 0 }), camera.toScreen({ x: 1024, y: 640 })];
    expect(first.x).toBeGreaterThan(200);
    expect(last.x).toBeLessThan(1000 - 150);
    expect(first.y).toBeGreaterThan(80);
    expect(last.y).toBeLessThan(800 - 160);
    expect(first.x - 200).toBeCloseTo(1000 - 150 - last.x);
    // It stays there, although nobody could zoom out this far by hand before.
    settle();
    expect(camera.toScreen({ x: 0, y: 0 }).x).toBeCloseTo(first.x);
  });

  it('ignores panels that leave too little room', () => {
    camera.fit({ left: 400, top: 0, right: 300, bottom: 0 });
    const crowded = [camera.x, camera.y, camera.scale];
    camera.fit();
    expect([camera.x, camera.y, camera.scale]).toEqual(crowded);
  });

  it('zooms by the same amount at any frame rate', () => {
    const other = new Camera(1024, 640);
    other.resize({ width: 1000, height: 800 });
    other.moveTo(500, 300, 4);
    camera.zoomBy(2);
    other.zoomBy(2);
    for (let i = 0; i < 6; i++) camera.update(1 / 60);
    for (let i = 0; i < 12; i++) other.update(1 / 120);
    expect(camera.scale).toBeCloseTo(other.scale, 5);
  });

  it('glides after a fling and comes to rest', () => {
    camera.fling(-900, 0);
    camera.update(1 / 60);
    expect(camera.x).toBeGreaterThan(500);
    settle();
    expect(camera.update(1 / 60)).toBe(false);
  });

  it('skips animation when motion is reduced', () => {
    camera.reducedMotion = true;
    camera.zoomBy(2);
    expect(camera.scale).toBeCloseTo(8);
    camera.fling(-900, 0);
    expect(camera.update(1 / 60)).toBe(false);
  });

  it('can keep whatever lies beyond the map out of a picture', () => {
    camera.moveTo(1000, 630, 4);
    camera.keepInside();
    expect(camera.toWorld({ x: 1000, y: 800 })).toEqual({ x: 1024, y: 640 });
    // A map that is smaller than the picture goes in its middle.
    camera.moveTo(300, 100, 1);
    camera.keepInside();
    expect(camera.y).toBe(320);
  });

  it('never loses the map', () => {
    camera.dragBy(1e6, -1e6);
    const { x, y } = camera.toWorld({ x: 500, y: 400 });
    expect(x).toBeGreaterThanOrEqual(0);
    expect(y).toBeLessThanOrEqual(640);
    camera.zoomBy(1e-6);
    settle();
    expect(camera.scale).toBeCloseTo(camera.minScale);
  });
});
