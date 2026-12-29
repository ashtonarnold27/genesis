/** Where the view looks. Positions are in cells, sizes in CSS pixels. */
export interface Viewport {
  width: number;
  height: number;
}

export interface Point {
  x: number;
  y: number;
}

/** Pixels per cell at the closest zoom. */
const MAX_SCALE = 56;
/** Share of the glide speed left after one second. */
const GLIDE = 0.018;
/** How quickly the zoom approaches its target, per second. */
const ZOOM_RATE = 13;

/**
 * A map camera with momentum and cursor-anchored zoom.
 *
 * It holds no references to the page, so every behaviour can be unit tested.
 */
export class Camera {
  x: number;
  y: number;
  scale = 1;
  #targetScale = 1;
  #anchor: { screen: Point; world: Point } | null = null;
  #velocity: Point = { x: 0, y: 0 };
  #viewport: Viewport = { width: 1, height: 1 };
  /** When true, movement and zoom apply at once instead of gliding. */
  reducedMotion = false;

  constructor(
    readonly worldWidth: number,
    readonly worldHeight: number,
  ) {
    this.x = worldWidth / 2;
    this.y = worldHeight / 2;
  }

  get viewport(): Viewport {
    return this.#viewport;
  }

  get minScale(): number {
    return this.fitScale * 0.8;
  }

  /** The scale at which the whole map is just visible. */
  get fitScale(): number {
    return Math.min(
      this.#viewport.width / this.worldWidth,
      this.#viewport.height / this.worldHeight,
    );
  }

  resize(viewport: Viewport): void {
    this.#viewport = {
      width: Math.max(1, viewport.width),
      height: Math.max(1, viewport.height),
    };
    this.#targetScale = this.#clampScale(this.#targetScale);
    this.scale = this.#clampScale(this.scale);
    this.#clampPosition();
  }

  /** Shows the whole map. */
  fit(): void {
    this.moveTo(this.worldWidth / 2, this.worldHeight / 2, this.fitScale * 0.95);
  }

  moveTo(x: number, y: number, scale = this.scale): void {
    this.x = x;
    this.y = y;
    this.scale = this.#clampScale(scale);
    this.#targetScale = this.scale;
    this.#velocity = { x: 0, y: 0 };
    this.#anchor = null;
    this.#clampPosition();
  }

  /** Moves just far enough that nothing beyond the map is in the picture. */
  keepInside(): void {
    const inside = (value: number, size: number, view: number) => {
      const margin = Math.min(size, view / this.scale) / 2;
      return Math.min(size - margin, Math.max(margin, value));
    };
    const { width, height } = this.#viewport;
    this.moveTo(
      inside(this.x, this.worldWidth, width),
      inside(this.y, this.worldHeight, height),
      this.scale,
    );
  }

  toWorld(screen: Point): Point {
    return {
      x: this.x + (screen.x - this.#viewport.width / 2) / this.scale,
      y: this.y + (screen.y - this.#viewport.height / 2) / this.scale,
    };
  }

  toScreen(world: Point): Point {
    return {
      x: (world.x - this.x) * this.scale + this.#viewport.width / 2,
      y: (world.y - this.y) * this.scale + this.#viewport.height / 2,
    };
  }

  /** Moves the map under the pointer by a distance in pixels. */
  dragBy(dx: number, dy: number): void {
    this.#anchor = null;
    this.#targetScale = this.scale;
    this.x -= dx / this.scale;
    this.y -= dy / this.scale;
    this.#clampPosition();
  }

  /** Lets go of the map while moving, in pixels per second. */
  fling(vx: number, vy: number): void {
    this.#velocity = this.reducedMotion ? { x: 0, y: 0 } : { x: -vx, y: -vy };
  }

  stop(): void {
    this.#velocity = { x: 0, y: 0 };
  }

  /** Zooms while the point under `screen` stays where it is. */
  zoomAt(screen: Point, factor: number): void {
    this.stop();
    this.#targetScale = this.#clampScale(this.#targetScale * factor);
    this.#anchor = { screen, world: this.toWorld(screen) };
    if (this.reducedMotion) this.#applyScale(this.#targetScale);
  }

  /** Moves and zooms at once, without easing: the map stays under the fingers. */
  pinch(dx: number, dy: number, middle: Point, factor: number): void {
    this.dragBy(dx, dy);
    this.#anchor = { screen: middle, world: this.toWorld(middle) };
    this.#targetScale = this.#clampScale(this.scale * factor);
    this.#applyScale(this.#targetScale);
  }

  zoomBy(factor: number): void {
    this.zoomAt({ x: this.#viewport.width / 2, y: this.#viewport.height / 2 }, factor);
  }

  /** Advances the animation. Returns true while something still moves. */
  update(seconds: number): boolean {
    let moving = false;

    const ratio = this.#targetScale / this.scale;
    if (Math.abs(ratio - 1) > 0.0005) {
      // Working with logarithms makes zoom speed look constant at every scale.
      const share = 1 - Math.exp(-ZOOM_RATE * seconds);
      this.#applyScale(this.scale * ratio ** share);
      moving = true;
    } else if (ratio !== 1) {
      this.#applyScale(this.#targetScale);
    }

    const { x: vx, y: vy } = this.#velocity;
    if (Math.hypot(vx, vy) > 4) {
      this.x += (vx * seconds) / this.scale;
      this.y += (vy * seconds) / this.scale;
      const keep = GLIDE ** seconds;
      this.#velocity = { x: vx * keep, y: vy * keep };
      this.#clampPosition();
      moving = true;
    } else {
      this.stop();
    }
    return moving;
  }

  #applyScale(scale: number): void {
    this.scale = scale;
    if (this.#anchor) {
      const { screen, world } = this.#anchor;
      this.x = world.x - (screen.x - this.#viewport.width / 2) / scale;
      this.y = world.y - (screen.y - this.#viewport.height / 2) / scale;
    }
    this.#clampPosition();
  }

  #clampScale(scale: number): number {
    return Math.min(MAX_SCALE, Math.max(this.minScale, scale));
  }

  /** Keeps the middle of the screen on the map, or centres a small map. */
  #clampPosition(): void {
    const clamp = (value: number, size: number, view: number) => {
      const visible = view / this.scale;
      // The allowed range shrinks to the centre as the whole map comes into view.
      const slack = Math.max(0, size / 2 - Math.min(visible, size) * 0.3);
      const reach = visible >= size ? size * 0.2 : slack;
      return Math.min(size / 2 + reach, Math.max(size / 2 - reach, value));
    };
    this.x = clamp(this.x, this.worldWidth, this.#viewport.width);
    this.y = clamp(this.y, this.worldHeight, this.#viewport.height);
  }
}
