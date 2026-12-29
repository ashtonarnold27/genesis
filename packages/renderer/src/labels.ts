import { type Realm, SITE_FIELDS } from '@genesis/protocol';
import type { Camera } from './camera';

const MOST = 26;
/** Space kept free around each name, in pixels. */
const MARGIN = 10;
const FONT = '"Hanken Grotesk Variable", system-ui, sans-serif';
const INK = '#f4f1ea';
const SHADE = 'rgb(8 12 17 / 0.85)';

interface Town {
  region: number;
  realm: number;
  name: string;
  x: number;
  y: number;
  people: number;
}

export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

interface Label extends Box {
  name: string;
  size: number;
  /** Names of realms are spaced out, and lie across their land. */
  isRealm: boolean;
}

interface RealmName {
  name: string;
  x: number;
  y: number;
  people: number;
}

/** Space between the letters of a realm's name, for each pixel of font size. */
const SPREAD = 0.22;

/**
 * Names of settlements. Larger places win where two names would touch.
 *
 * They are ordinary page elements above the canvas, so they stay sharp when
 * the map is drawn at a lower resolution to keep up.
 */
export class Labels {
  #layer = document.createElement('div');
  #towns: Town[] = [];
  #realms: RealmName[] = [];
  #shown: Label[] = [];
  #pool: HTMLElement[] = [];
  #widths = new Map<string, number>();
  #pen = document.createElement('canvas').getContext('2d');

  constructor(host: HTMLElement) {
    this.#layer.style.cssText = 'position:absolute;inset:0;overflow:hidden;pointer-events:none';
    // The same names can be read in the panels.
    this.#layer.setAttribute('aria-hidden', 'true');
    host.append(this.#layer);
  }

  update(sites: Float32Array, names: ReadonlyMap<number, string>, realms: Realm[]): void {
    this.#towns = [];
    for (let i = 0; i < sites.length; i += SITE_FIELDS) {
      const [region = 0, x = 0, y = 0, people = 0] = sites.subarray(i, i + 4);
      const name = names.get(region);
      if (name) this.#towns.push({ region, realm: sites[i + 9] ?? 0, name, x, y, people });
    }
    this.#towns.sort((a, b) => b.people - a.people || a.region - b.region);
    this.#realms = realms.flatMap(({ id, name }) => {
      let [x, y, people] = [0, 0, 0];
      for (const town of this.#towns) {
        if (town.realm !== id) continue;
        x += town.x * town.people;
        y += town.y * town.people;
        people += town.people;
      }
      return people > 0 ? [{ name, x: x / people, y: y / people, people }] : [];
    });
    this.#realms.sort((a, b) => b.people - a.people);
  }

  /** Puts names where they belong for this view. */
  place(camera: Camera, withRealms: boolean): void {
    this.#shown = this.#choose(camera, withRealms);
    this.#shown.forEach(({ name, size, left, top, isRealm }, i) => {
      const element = this.#elementAt(i);
      if (element.textContent !== name) element.textContent = name;
      element.style.fontSize = `${size}px`;
      element.style.letterSpacing = isRealm ? `${SPREAD}em` : '0';
      element.style.opacity = isRealm ? '0.92' : '1';
      element.style.transform = `translate(${left.toFixed(1)}px, ${top.toFixed(1)}px)`;
      element.hidden = false;
    });
    for (const element of this.#pool.slice(this.#shown.length)) element.hidden = true;
  }

  /** Draws the names that are showing onto a picture of the map. */
  drawOn(canvas: HTMLCanvasElement, scale: number): void {
    const pen = canvas.getContext('2d');
    if (!pen) return;
    pen.scale(scale, scale);
    pen.textBaseline = 'top';
    pen.lineJoin = 'round';
    for (const { name, size, left, top, isRealm } of this.#shown) {
      pen.letterSpacing = isRealm ? `${SPREAD * size}px` : '0px';
      pen.font = `600 ${size}px ${FONT}`;
      pen.strokeStyle = SHADE;
      pen.lineWidth = 3;
      pen.strokeText(name, left, top);
      pen.fillStyle = INK;
      pen.fillText(name, left, top);
    }
  }

  destroy(): void {
    this.#layer.remove();
  }

  #choose(camera: Camera, withRealms: boolean): Label[] {
    const { width, height } = camera.viewport;
    const labels: Label[] = [];
    for (const realm of withRealms ? this.#realms : []) {
      const name = realm.name.toUpperCase();
      const at = camera.toScreen(realm);
      const size = Math.min(26, 11 + Math.sqrt(realm.people) * 0.55);
      const wide = (this.#measure(name) + name.length * SPREAD) * size;
      const [left, top] = [at.x - wide / 2, at.y - size * 0.6];
      const label = { name, size, left, top, right: left + wide, bottom: top + size * 1.2 };
      if (label.right < 0 || left > width || label.bottom < 0 || top > height) continue;
      if (labels.some((other) => touches(label, other))) continue;
      labels.push({ ...label, isRealm: true });
    }
    // From afar only towns are named, and hamlets appear on the way in.
    const { scale } = camera;
    const least = scale > 9 ? 1 : scale > 4 ? 14 : scale > 2.2 ? 30 : 45;
    const lift = 9 + Math.min(34, scale * 0.8);
    for (const { name, people, x, y } of this.#towns) {
      if (labels.length === MOST || people < least) break;
      const at = camera.toScreen({ x, y });
      if (at.x < 0 || at.y < 0 || at.x > width || at.y > height) continue;
      const size =
        people >= 250 ? 19 : people >= 120 ? 16.5 : people >= 60 ? 15 : people >= 25 ? 13.5 : 12.5;
      const left = at.x - (this.#measure(name) * size) / 2;
      const top = at.y - lift - size * 1.2;
      const right = left + this.#measure(name) * size;
      const label = { name, size, left, top, right, bottom: at.y - lift, isRealm: false };
      if (!labels.some((other) => touches(label, other))) labels.push(label);
    }
    return labels;
  }

  /** Width of a name for each pixel of font size. */
  #measure(name: string): number {
    const known = this.#widths.get(name);
    if (known !== undefined) return known;
    if (!this.#pen) return name.length * 0.55;
    this.#pen.font = `600 100px ${FONT}`;
    const width = this.#pen.measureText(name).width / 100;
    this.#widths.set(name, width);
    return width;
  }

  #elementAt(i: number): HTMLElement {
    const known = this.#pool[i];
    if (known) return known;
    const element = document.createElement('span');
    element.style.cssText =
      `position:absolute;left:0;top:0;font:600 13px/1.2 ${FONT};color:${INK};` +
      `white-space:nowrap;text-shadow:0 0 3px ${SHADE},0 1px 2px ${SHADE},0 0 6px ${SHADE}`;
    this.#pool.push(element);
    this.#layer.append(element);
    return element;
  }
}

export function touches(a: Box, b: Box): boolean {
  return (
    a.left < b.right + MARGIN &&
    b.left < a.right + MARGIN &&
    a.top < b.bottom + MARGIN / 2 &&
    b.top < a.bottom + MARGIN / 2
  );
}
