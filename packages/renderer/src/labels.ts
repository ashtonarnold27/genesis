import { type Realm, SITE_FIELDS, SPEECH_FIELDS, type Speech } from '@genesis/protocol';
import { bannerUrl } from './banner';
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
  /** Names of realms and languages are spaced out, and lie across their land. */
  isWide: boolean;
  /** Address of the banner over it, or nothing. */
  banner: string;
}

interface WideName {
  name: string;
  x: number;
  y: number;
  people: number;
  banner: string;
}

/** What the wide names stand for, if there are any. */
export type Naming = 'realms' | 'tongues' | null;

/** Space between the letters of a wide name, for each pixel of font size. */
const SPREAD = 0.22;
/** Height of a banner for each pixel of font size, and the gap below it. */
const BANNER = 1.75;
const BELOW = 0.25;

/**
 * Names of settlements. Larger places win where two names would touch.
 *
 * They are ordinary page elements above the canvas, so they stay sharp when
 * the map is drawn at a lower resolution to keep up.
 */
export class Labels {
  #layer = document.createElement('div');
  #towns: Town[] = [];
  #wide: Record<'realms' | 'tongues', WideName[]> = { realms: [], tongues: [] };
  #shown: Label[] = [];
  #pool: HTMLElement[] = [];
  #widths = new Map<string, number>();
  /** Banners ready to be drawn onto a picture. */
  #banners = new Map<string, HTMLImageElement>();
  #pen = document.createElement('canvas').getContext('2d');

  constructor(host: HTMLElement) {
    this.#layer.style.cssText = 'position:absolute;inset:0;overflow:hidden;pointer-events:none';
    // The same names can be read in the panels.
    this.#layer.setAttribute('aria-hidden', 'true');
    host.append(this.#layer);
  }

  update(
    sites: Float32Array,
    names: ReadonlyMap<number, string>,
    realms: Realm[],
    { places, languages }: Speech,
  ): void {
    this.#towns = [];
    for (let i = 0; i < sites.length; i += SITE_FIELDS) {
      const [region = 0, x = 0, y = 0, people = 0] = sites.subarray(i, i + 4);
      const name = names.get(region);
      if (name) this.#towns.push({ region, realm: sites[i + 9] ?? 0, name, x, y, people });
    }
    this.#towns.sort((a, b) => b.people - a.people || a.region - b.region);
    this.#wide.realms = realms.flatMap((realm) =>
      middleOf(
        realm.name,
        this.#towns.filter((town) => town.realm === realm.id),
        this.#load(bannerUrl(realm)),
      ),
    );
    this.#wide.tongues = languages.flatMap(({ name }, k) => {
      const spoken = [];
      for (let i = 0; i < places.length; i += SPEECH_FIELDS) {
        const [, x = 0, y = 0, people = 0, language] = places.subarray(i, i + SPEECH_FIELDS);
        if (language === k + 1) spoken.push({ x, y, people });
      }
      return middleOf(name, spoken);
    });
    for (const names of Object.values(this.#wide)) names.sort((a, b) => b.people - a.people);
  }

  /** Puts names where they belong for this view. */
  place(camera: Camera, naming: Naming): void {
    this.#shown = this.#choose(camera, naming);
    this.#shown.forEach(({ name, size, left, top, isWide, banner }, i) => {
      const element = this.#elementAt(i);
      if (element.textContent !== name) element.textContent = name;
      element.style.fontSize = `${size}px`;
      element.style.letterSpacing = isWide ? `${SPREAD}em` : '0';
      element.style.opacity = isWide ? '0.92' : '1';
      element.style.backgroundImage = banner && `url("${banner}")`;
      element.style.backgroundSize = `auto ${BANNER * size}px`;
      element.style.paddingTop = banner ? `${(BANNER + BELOW) * size}px` : '0';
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
    for (const { name, size, left, top: start, right, isWide, banner } of this.#shown) {
      let top = start;
      const image = this.#banners.get(banner);
      if (image) {
        const [high, wide] = [BANNER * size, (BANNER * size * 5) / 6];
        // One that has not been read yet is left out, but its room is kept.
        if (image.complete) {
          pen.drawImage(image, (left + right - SPREAD * size - wide) / 2, top, wide, high);
        }
        top += high + BELOW * size;
      }
      pen.letterSpacing = isWide ? `${SPREAD * size}px` : '0px';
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

  #choose(camera: Camera, naming: Naming): Label[] {
    const { width, height } = camera.viewport;
    const labels: Label[] = [];
    /** Where nothing else can go. A banner is narrower than its name. */
    const taken: Box[] = [];
    const isFree = (box: Box) => !taken.some((other) => touches(box, other));
    const [west, east] = [0, camera.worldWidth].map((x) => camera.toScreen({ x, y: 0 }).x) as [
      number,
      number,
    ];
    for (const wideName of naming ? this.#wide[naming] : []) {
      const name = wideName.name.toUpperCase();
      const at = camera.toScreen(wideName);
      const size = Math.min(26, 11 + Math.sqrt(wideName.people) * 0.55);
      const wide = (this.#measure(name) + name.length * SPREAD) * size;
      const left = within(at.x - wide / 2, wide, west, east);
      const top = at.y - size * 0.6;
      const right = left + wide;
      const bottom = top + size * 1.2;
      if (right < 0 || left > width || bottom < 0 || top > height) continue;
      const label = { name, size, left, top, right, bottom, isWide: true, banner: '' };
      if (!isFree(label)) continue;
      const half = (BANNER * size * 5) / 12;
      const middle = left + (wide - SPREAD * size) / 2;
      const above = top - (BANNER + BELOW) * size;
      const cloth = { left: middle - half, right: middle + half, top: above, bottom: top };
      // Where it is too crowded for the banner, there is still the name.
      const hasBanner = wideName.banner !== '' && isFree(cloth);
      labels.push(hasBanner ? { ...label, top: above, banner: wideName.banner } : label);
      taken.push(label);
      if (hasBanner) taken.push(cloth);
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
      const label = {
        name,
        size,
        left,
        top,
        right,
        bottom: at.y - lift,
        isWide: false,
        banner: '',
      };
      if (!isFree(label)) continue;
      labels.push(label);
      taken.push(label);
    }
    return labels;
  }

  #load(banner: string): string {
    if (!this.#banners.has(banner)) {
      const image = new Image();
      image.src = banner;
      this.#banners.set(banner, image);
    }
    return banner;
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
      `background-repeat:no-repeat;background-position:calc(50% - ${SPREAD / 2}em) 0;` +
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

/**
 * Where a name starts so that it does not hang over the edge of the world,
 * where a picture of the map is cut off. One that is wider than the world
 * stays where it is.
 */
export function within(left: number, wide: number, west: number, east: number): number {
  return wide > east - west ? left : Math.min(east - wide, Math.max(west, left));
}

/** Puts a name in the middle of the people it is about. */
function middleOf(
  name: string,
  places: readonly { x: number; y: number; people: number }[],
  banner = '',
): WideName[] {
  let [x, y, people] = [0, 0, 0];
  for (const place of places) {
    x += place.x * place.people;
    y += place.y * place.people;
    people += place.people;
  }
  return people > 0 ? [{ name, x: x / people, y: y / people, people, banner }] : [];
}
