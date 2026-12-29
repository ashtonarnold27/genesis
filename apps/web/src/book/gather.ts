import { type Citizen, dateFromTick, type WorldData } from '@genesis/protocol';
import { type LayerId, realmColour, tongueColour, type WorldView } from '@genesis/renderer';
import { readYears } from '../state/analytics';
import { toLink } from '../state/link';
import { useStore } from '../state/store';
import { positionOf } from '../ui/person';
import { type Chapter, chaptersOf } from './chapters';
import type { Material } from './pages';

/** What a book needs from whoever moves through history. */
export interface Guide {
  world: WorldData;
  view: WorldView;
  /** The last day of the history. */
  last: number;
  /** Goes to a day, and comes back once the map shows it. */
  arrive: (tick: number) => Promise<unknown>;
  /** Looks into somebody's mind. */
  meet: (id: number) => Promise<Citizen | null>;
  report: (done: number) => void;
  /** Whether nobody wants the book any more. */
  stopped: () => boolean;
}

/** Early summer, when the land looks its best. */
const SUMMER = 100;
const YEAR = 360;
/** Pictures are no wider than this, or a book would be too large to send. */
const WIDEST = 1500;

/**
 * Travels through a history and collects what a book of it needs. It begins at
 * the end, because only the whole record tells where the chapters are.
 */
export async function gather(guide: Guide): Promise<Material | null> {
  const { world, view, last, arrive, meet, report, stopped } = guide;
  const { seed } = world.settings;
  const rgb = (colour: readonly number[]) => `rgb(${colour.map(Math.round).join(' ')})`;
  const show = (layer: LayerId) => {
    view.setLayer(layer);
    return pictureOf(view, world);
  };

  await arrive(last);
  if (stopped()) return null;
  view.camera?.fit();
  const { frame, history, annals, realms, languages, branches } = useStore.getState();
  if (!frame || !history) return null;
  const years = readYears(history);
  const chapters = chaptersOf(years, annals);
  const steps = chapters.length + 2;
  const finalView = show('terrain');
  const realmsView = realms.length > 0 ? show('realms') : null;
  const languagesView = languages.length > 1 ? show('tongues') : null;
  report(1 / steps);

  view.setLayer('terrain');
  const citizen = await meet(witnessOf(realms, frame.people));
  const at = citizen && positionOf(frame.people, citizen.who.id);
  let witness: Material['witness'] = null;
  if (citizen && at) {
    view.camera?.moveTo(at[0], at[1], 14);
    witness = { citizen, at, view: pictureOf(view, world) };
  }
  view.camera?.fit();
  report(2 / steps);

  const views: Material['views'] = [];
  for (const [i, chapter] of chapters.entries()) {
    if (i < chapters.length - 1) await arrive(dayOf(chapter));
    if (stopped()) return null;
    views.push(i < chapters.length - 1 ? show('terrain') : finalView);
    report((3 + i) / steps);
  }
  return {
    seed,
    link: `${location.origin}${location.pathname}#${toLink(world.settings)}`,
    deeds: branches.find(({ id }) => id === frame.branch)?.changes.length ?? 0,
    years,
    now: dateFromTick(frame.tick).year,
    chapters,
    views,
    realmsView,
    languagesView,
    realms: realms.map((realm) => ({ realm, colour: rgb(realmColour(realm.id)) })),
    languages: languages.map((language) => ({
      language,
      colour: rgb(tongueColour(...language.tint)),
    })),
    alive: years.at(-1)?.alive ?? 0,
    witness,
  };
}

/** The last summer of a chapter. */
const dayOf = ({ to }: Chapter) => (to - 1) * YEAR + SUMMER;

/** Whoever rules the largest realm, or else the first person of all. */
function witnessOf(realms: Material['realms'][number]['realm'][], people: Float32Array): number {
  const largest = realms.toSorted((a, b) => b.people - a.people)[0];
  return largest?.ruler?.id ?? people[0] ?? 0;
}

/** The map as it is now, without the emptiness around the world. */
function pictureOf(view: WorldView, { width, height }: WorldData): string | null {
  const { camera } = view;
  if (!camera) return null;
  const { viewport, x, y, scale } = camera;
  const whole = document.createElement('canvas');
  const sharp = Math.min(2, globalThis.devicePixelRatio || 1);
  [whole.width, whole.height] = [viewport.width * sharp, viewport.height * sharp];
  view.paint(whole);
  const edge = (at: number, middle: number, size: number) =>
    Math.min(size, Math.max(0, (at - middle) * scale + size / 2));
  const [left, right] = [edge(0, x, viewport.width), edge(width, x, viewport.width)];
  const [top, bottom] = [edge(0, y, viewport.height), edge(height, y, viewport.height)];
  const share = Math.min(1, WIDEST / ((right - left) * sharp));
  const picture = document.createElement('canvas');
  picture.width = Math.max(1, Math.round((right - left) * sharp * share));
  picture.height = Math.max(1, Math.round((bottom - top) * sharp * share));
  const from = [left, top, right - left, bottom - top].map((n) => n * sharp) as [
    number,
    number,
    number,
    number,
  ];
  picture.getContext('2d')?.drawImage(whole, ...from, 0, 0, picture.width, picture.height);
  // Every browser can write this kind.
  return picture.toDataURL('image/jpeg', 0.85);
}
