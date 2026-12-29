import type { Camera, Point } from './camera';

export interface InputHandlers {
  onTap(point: Point): void;
  /** The person moved the map by hand. */
  onPan(): void;
  /** The person asked for the whole map. */
  onFit(): void;
  /** What is in hand. A brush paints where one finger would move the map. */
  tool(): 'brush' | 'other' | null;
  /** A brush touches the map here. */
  onPaint(point: Point): void;
  onPaintEnd(): void;
  /** The pointer is here, or left the map. */
  onHover(point: Point | null): void;
}

/** Movement below this many pixels still counts as a tap. */
const TAP_SLOP = 5;
/** Fingers are less steady than mice. */
const FINGER_SLOP = 12;
const KEY_SPEED = 620;

/** Connects mouse, trackpad, touch and keyboard to a camera. */
export class CameraInput {
  #pointers = new Map<number, Point>();
  #travel = 0;
  #slop = TAP_SLOP;
  /** The pointer that holds the brush. */
  #brush: number | null = null;
  #samples: { time: number; x: number; y: number }[] = [];
  #keys = new Set<string>();
  #listeners = new AbortController();

  constructor(
    readonly element: HTMLElement,
    readonly camera: () => Camera | null,
    readonly handlers: InputHandlers,
  ) {
    const options = { signal: this.#listeners.signal };
    element.addEventListener('pointerdown', this.#down, options);
    element.addEventListener('pointermove', this.#move, options);
    element.addEventListener('pointerup', this.#up, options);
    element.addEventListener('pointercancel', this.#cancel, options);
    element.addEventListener('pointerleave', () => this.handlers.onHover(null), options);
    element.addEventListener('wheel', this.#wheel, { ...options, passive: false });
    element.addEventListener('dblclick', this.#doubleClick, options);
    element.addEventListener('keydown', this.#keyDown, options);
    element.addEventListener('keyup', (event) => this.#keys.delete(event.key), options);
    element.addEventListener('blur', () => this.#keys.clear(), options);
  }

  destroy(): void {
    this.#listeners.abort();
  }

  /** Applies held keys. Call once per frame. */
  update(seconds: number): void {
    const held = (...names: string[]) => (names.some((name) => this.#keys.has(name)) ? 1 : 0);
    const dx = held('ArrowRight', 'd') - held('ArrowLeft', 'a');
    const dy = held('ArrowDown', 's') - held('ArrowUp', 'w');
    if (dx || dy) {
      const step = (KEY_SPEED * seconds) / Math.hypot(dx, dy);
      this.camera()?.dragBy(-dx * step, -dy * step);
      this.handlers.onPan();
    }
  }

  #point(event: MouseEvent): Point {
    const box = this.element.getBoundingClientRect();
    return { x: event.clientX - box.left, y: event.clientY - box.top };
  }

  #down = (event: PointerEvent): void => {
    if (event.button !== 0 && event.button !== 1) return;
    this.element.setPointerCapture(event.pointerId);
    this.element.focus({ preventScroll: true });
    this.#pointers.set(event.pointerId, this.#point(event));
    if (this.#pointers.size === 1) {
      this.#travel = 0;
      this.#slop = event.pointerType === 'touch' ? FINGER_SLOP : TAP_SLOP;
    }
    this.#samples = [];
    this.camera()?.stop();
    if (this.#pointers.size > 1) {
      // A second finger moves the map, so the first one no longer paints.
      this.#liftBrush();
    } else if (event.button === 0 && this.handlers.tool() === 'brush') {
      this.#brush = event.pointerId;
      this.handlers.onPaint(this.#point(event));
    }
    this.handlers.onHover(this.#point(event));
  };

  #liftBrush(): void {
    if (this.#brush === null) return;
    this.#brush = null;
    this.handlers.onPaintEnd();
  }

  #move = (event: PointerEvent): void => {
    const point = this.#point(event);
    if (this.#pointers.size < 2) this.handlers.onHover(point);
    if (this.#brush === event.pointerId) {
      this.handlers.onPaint(point);
      this.#pointers.set(event.pointerId, point);
      return;
    }
    const before = this.#pointers.get(event.pointerId);
    const camera = this.camera();
    if (!before || !camera) return;

    if (this.#pointers.size === 1) {
      this.#travel += Math.hypot(point.x - before.x, point.y - before.y);
      if (this.#travel > this.#slop) {
        camera.dragBy(point.x - before.x, point.y - before.y);
        this.handlers.onPan();
      }
      this.#samples.push({ time: event.timeStamp, ...point });
      if (this.#samples.length > 6) this.#samples.shift();
    } else {
      this.#travel = Number.POSITIVE_INFINITY;
      const other = [...this.#pointers].find(([id]) => id !== event.pointerId)?.[1];
      if (other) {
        const spread = (p: Point) => Math.max(1, Math.hypot(p.x - other.x, p.y - other.y));
        const middle = { x: (point.x + other.x) / 2, y: (point.y + other.y) / 2 };
        const factor = spread(point) / spread(before);
        camera.pinch((point.x - before.x) / 2, (point.y - before.y) / 2, middle, factor);
        this.handlers.onPan();
      }
    }
    this.#pointers.set(event.pointerId, point);
  };

  #up = (event: PointerEvent): void => {
    if (event.pointerType === 'touch') this.handlers.onHover(null);
    if (this.#brush === event.pointerId) {
      this.#pointers.delete(event.pointerId);
      this.#liftBrush();
      return;
    }
    if (!this.#pointers.delete(event.pointerId) || this.#pointers.size > 0) return;
    if (this.#travel <= this.#slop) {
      this.handlers.onTap(this.#point(event));
      return;
    }
    const first = this.#samples[0];
    const last = this.#samples.at(-1);
    // A pause before letting go means the person wanted the map to stay put.
    if (first && last && last.time > first.time && event.timeStamp - last.time < 60) {
      const seconds = (last.time - first.time) / 1000;
      this.camera()?.fling((last.x - first.x) / seconds, (last.y - first.y) / seconds);
    }
  };

  #cancel = (event: PointerEvent): void => {
    this.#pointers.delete(event.pointerId);
    if (this.#brush === event.pointerId) this.#liftBrush();
  };

  #wheel = (event: WheelEvent): void => {
    event.preventDefault();
    // Mice report lines, trackpads report pixels, and pinches set ctrlKey.
    const unit = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 18 : 1;
    const speed = event.ctrlKey ? 0.011 : 0.0021;
    const delta = Math.max(-160, Math.min(160, event.deltaY * unit));
    this.camera()?.zoomAt(this.#point(event), Math.exp(-delta * speed));
  };

  #doubleClick = (event: MouseEvent): void => {
    if (this.handlers.tool()) return;
    this.camera()?.zoomAt(this.#point(event), event.shiftKey ? 1 / 2.2 : 2.2);
  };

  #keyDown = (event: KeyboardEvent): void => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const camera = this.camera();
    if (!camera) return;
    if (event.key === '+' || event.key === '=') camera.zoomBy(1.5);
    else if (event.key === '-') camera.zoomBy(1 / 1.5);
    else if (event.key === '0') this.handlers.onFit();
    else if (event.key === 'Enter') {
      this.handlers.onTap({ x: camera.viewport.width / 2, y: camera.viewport.height / 2 });
    } else {
      this.#keys.add(event.key);
      if (event.key.startsWith('Arrow')) event.preventDefault();
      return;
    }
    event.preventDefault();
  };
}
