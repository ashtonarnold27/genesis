/** Render scales to choose from, sharpest first. */
const STEPS = [1, 0.8, 0.65, 0.5] as const;
const SLOW_MS = 24;
const FAST_MS = 13;
const WINDOW = 40;
/** Very slow machines should not have to wait for a whole window. */
const PATIENCE_MS = 2000;
const GAP_MS = 500;

/**
 * Lowers the render resolution when frames take too long.
 *
 * Losing some sharpness is far less noticeable than a stuttering camera. It
 * steps back up only after a long smooth stretch, and only once per step, so
 * it cannot flicker between two levels.
 */
export class QualityGovernor {
  #step = 0;
  #sum = 0;
  #frames = 0;
  #smoothWindows = 0;
  #afterGap = false;
  #failedSteps = new Set<number>();

  get renderScale(): number {
    return STEPS[this.#step] ?? 1;
  }

  /** Records one frame. Returns true when the render scale changed. */
  record(milliseconds: number): boolean {
    // One long gap means the tab was hidden. Several in a row mean that drawing
    // is slower than anything else here expects, and that is when it matters most.
    const isGap = milliseconds > GAP_MS;
    const isHidden = isGap && !this.#afterGap;
    this.#afterGap = isGap;
    if (isHidden) return false;
    this.#sum += milliseconds;
    this.#frames += 1;
    if (this.#frames < WINDOW && this.#sum < PATIENCE_MS) return false;

    const average = this.#sum / this.#frames;
    this.#sum = 0;
    this.#frames = 0;

    if (average > SLOW_MS) {
      this.#smoothWindows = 0;
      if (this.#step >= STEPS.length - 1) return false;
      this.#failedSteps.add(this.#step);
      this.#step += 1;
      return true;
    }
    this.#smoothWindows = average < FAST_MS ? this.#smoothWindows + 1 : 0;
    const sharper = this.#step - 1;
    if (this.#smoothWindows >= 8 && sharper >= 0 && !this.#failedSteps.has(sharper)) {
      this.#smoothWindows = 0;
      this.#step = sharper;
      return true;
    }
    return false;
  }
}
