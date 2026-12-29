import { EMBLEMS, type Realm } from '@genesis/protocol';
import type { Rgb } from './layers';
import { realmColour } from './realms';

type Emblem = (typeof EMBLEMS)[number];

/** What a banner is made of. Each part says something about the realm. */
export interface Banner {
  /** Shape of the cloth: the form of rule, as in `FORMS`. */
  form: number;
  /** How the cloth is divided: the people who founded it. */
  division: number;
  /** What it shows: what the place where it began has more of than most. */
  emblem: Emblem;
  /** The colour of the realm on the map. */
  colour: Rgb;
}

type Bearer = Pick<Realm, 'id' | 'form' | 'origin'>;

export function bannerOf({ id, form, origin }: Bearer): Banner {
  let best = 0;
  origin.marks.forEach((mark, i) => {
    if (mark > (origin.marks[best] ?? 0)) best = i;
  });
  return {
    form,
    division: origin.band % DIVISIONS.length,
    emblem: EMBLEMS[best] ?? 'sea',
    colour: realmColour(id),
  };
}

const CLOTH = [
  // A council hangs up a pennon, a chief a swallowtail, a king a shield.
  'M3 2H37V32L20 46L3 32Z',
  'M3 2H37V46L20 36L3 46Z',
  'M3 11H37V29C37 38 29 43 20 47C11 43 3 38 3 29Z',
];
const CROWN = 'M11 9L9.5 1.5L15 5L20 0.5L25 5L30.5 1.5L29 9Z';

/** Parts of the cloth in a second colour, one way for each founding people. */
const DIVISIONS = [
  'M0 0H40V13H0Z',
  'M20 0H40V48H20Z',
  'M0 48V34L20 18L40 34V48Z',
  'M0 0H12L40 34V48H28L0 14Z',
  'M0 0H9V48H0ZM31 0H40V48H31Z',
];

/** Drawn in a box of 24 by 24. Lines are given by their width. */
const DRAWINGS: Record<Emblem, { fill?: string; line?: string; width?: number; cut?: string }> = {
  sea: {
    line: 'M1 6q5.5-5 11 0t11 0M1 13q5.5-5 11 0t11 0M1 20q5.5-5 11 0t11 0',
    width: 2.8,
  },
  fish: {
    fill: 'M1 12C5 5 13 4.5 18 10.5L23 6V18L18 13.5C13 19.5 5 19 1 12Z',
    cut: 'M5.2 10.8a1.2 1.2 0 1 0 2.4 0a1.2 1.2 0 1 0-2.4 0Z',
  },
  forest: { fill: 'M12 0L18 8H15.2L20 15H16.2L21.5 20.5H13.6V24H10.4V20.5H2.5L7.8 15H4L8.8 8H6Z' },
  game: {
    fill: 'M8.4 12.5H15.6L14 21.5L12 23.5L10 21.5Z',
    line: 'M10.5 13C5 12 3 8 3.5 1M13.5 13C19 12 21 8 20.5 1M3.6 7L0.8 4.5M20.4 7L23.2 4.5M7 11.2L8 4.5M17 11.2L16 4.5',
    width: 1.9,
  },
  fields: {
    fill: 'M12 0C14 2.4 14 4.6 12 7C10 4.6 10 2.4 12 0ZM11 11C7.6 10.8 6 9.2 5.8 5.8C9.2 6 10.8 7.6 11 11ZM13 11C16.4 10.8 18 9.2 18.2 5.8C14.8 6 13.2 7.6 13 11ZM11 17C7.6 16.8 6 15.2 5.8 11.8C9.2 12 10.8 13.6 11 17ZM13 17C16.4 16.8 18 15.2 18.2 11.8C14.8 12 13.2 13.6 13 17Z',
    line: 'M12 8V24',
    width: 1.8,
  },
  ore: {
    fill: 'M1 10.5C5.5 2.5 18.5 2.5 23 10.5C17 7 7 7 1 10.5Z',
    line: 'M12 4.5V24',
    width: 2.8,
  },
  heights: {
    fill: 'M0 21L9 3L14 12.5L16.5 8.5L24 21Z',
    cut: 'M5.5 10L8 12L9.6 10.2L11.3 11.8L12.9 10.2L13.8 12L11.3 13.8L9.6 12.2L8 14L4.7 11.6Z',
  },
  cold: {
    line: 'M12 1V23M2.5 6.5L21.5 17.5M21.5 6.5L2.5 17.5M9 3L12 6L15 3M9 21L12 18L15 21M2.6 10.4L6.7 9.2L5.6 5.1M21.4 13.6L17.3 14.8L18.4 18.9M21.4 10.4L17.3 9.2L18.4 5.1M2.6 13.6L6.7 14.8L5.6 18.9',
    width: 1.7,
  },
  heat: {
    fill: 'M12 7a5 5 0 1 0 0 10a5 5 0 1 0 0-10ZM10.4 5L12 0L13.6 5ZM10.4 19L12 24L13.6 19ZM5 10.4L0 12L5 13.6ZM19 10.4L24 12L19 13.6ZM5.9 8.2L3.5 3.5L8.2 5.9ZM18.1 8.2L20.5 3.5L15.8 5.9ZM5.9 15.8L3.5 20.5L8.2 18.1ZM18.1 15.8L20.5 20.5L15.8 18.1Z',
  },
  river: {
    fill: 'M12 0C17 7.5 19.8 11.5 19.8 15.8A7.8 7.8 0 0 1 4.2 15.8C4.2 11.5 7 7.5 12 0Z',
    cut: 'M8 15.5C8 18.2 9.6 19.8 12 20V18.2C10.6 18 9.7 17 9.7 15.5Z',
  },
};

const PALE = '#f6eedc';
const GOLD = '#e8bd62';

const shade = (colour: Rgb, by: number) =>
  `rgb(${colour.map((part) => Math.round(part * by)).join(' ')})`;

/** Draws a banner, 40 by 48. */
export function drawBanner({ form, division, emblem, colour }: Banner): string {
  const cloth = CLOTH[form] ?? CLOTH[0];
  const { fill, line, width, cut } = DRAWINGS[emblem];
  // Pale signs need a dark ground: heralds knew that before anybody measured
  // contrast. The bright colour of the map goes round the edge.
  const [ground, second] = [shade(colour, 0.5), shade(colour, 0.32)];
  const lift = form === 2 ? 14.5 : form === 1 ? 8.5 : 9;
  return [
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 48" width="40" height="48">',
    `<clipPath id="c"><path d="${cloth}"/></clipPath>`,
    `<g clip-path="url(#c)"><path fill="${ground}" d="M0 0H40V48H0Z"/>`,
    `<path fill="${second}" d="${DIVISIONS[division]}"/></g>`,
    `<path fill="none" stroke="${shade(colour, 1)}" stroke-width="2.6" stroke-linejoin="round" d="${cloth}"/>`,
    form === 2 ? `<path fill="${GOLD}" d="${CROWN}"/>` : '',
    `<g transform="translate(8.6 ${lift}) scale(.95)">`,
    fill ? `<path fill="${PALE}" d="${fill}"/>` : '',
    line
      ? `<path fill="none" stroke="${PALE}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round" d="${line}"/>`
      : '',
    cut ? `<path fill="${ground}" d="${cut}"/>` : '',
    '</g></svg>',
  ].join('');
}

const drawn = new Map<string, string>();

/** The banner of a realm as the address of a picture. */
export function bannerUrl(realm: Bearer): string {
  const banner = bannerOf(realm);
  const key = `${realm.id}:${banner.form}:${banner.division}:${banner.emblem}`;
  let url = drawn.get(key);
  if (!url) {
    url = `data:image/svg+xml,${encodeURIComponent(drawBanner(banner))}`;
    drawn.set(key, url);
  }
  return url;
}
