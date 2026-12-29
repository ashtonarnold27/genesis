import {
  type Branch,
  PERSON_FIELDS,
  type Realm,
  SITE_FIELDS,
  type WorldData,
} from '@genesis/protocol';
import type { LayerId, WorldView } from '@genesis/renderer';
import { pictureOf } from '../book/picture';
import { type Moment, useStore } from '../state/store';
import { branchName, sharedUntil } from '../state/timeline';

/** What the maps of two timelines can be compared by. */
export const SIGHTS = [
  { layer: 'terrain', name: 'Land' },
  { layer: 'realms', name: 'Realms' },
  { layer: 'tongues', name: 'Languages' },
] as const satisfies readonly { layer: LayerId; name: string }[];

/** Where a place's record says whether it is a settlement. */
const NAMED = 8;

export interface Side {
  branch: number;
  name: string;
  /** One picture for each of `SIGHTS`. */
  views: (string | null)[];
  people: number;
  settlements: number;
  realms: Realm[];
  languages: number;
}

/** Two timelines on one day. */
export interface Comparison {
  tick: number;
  /** The day they parted. */
  split: number;
  sides: [Side, Side];
}

export interface Guide {
  world: WorldData;
  view: WorldView;
  tick: number;
  pair: readonly [Branch, Branch];
  arrive: (moment: Moment) => Promise<unknown>;
  report: (done: number) => void;
  stopped: () => boolean;
}

/** Places that have a name, as the analytics count them. */
function settlementsIn(sites: Float32Array): number {
  let count = 0;
  for (let i = NAMED; i < sites.length; i += SITE_FIELDS) if (sites[i]) count += 1;
  return count;
}

export async function gather({
  world,
  view,
  tick,
  pair,
  arrive,
  report,
  stopped,
}: Guide): Promise<Comparison | null> {
  const { branches } = useStore.getState();
  const look = async (branch: Branch, done: number): Promise<Side | null> => {
    // One of them may have to live through many years yet.
    let start: number | null = null;
    const unsubscribe = useStore.subscribe(({ frame }, before) => {
      if (!frame || frame === before.frame || frame.heading !== tick || frame.branch !== branch.id)
        return;
      start ??= frame.tick;
      report(done + ((frame.tick - start) / Math.max(1, tick - start)) * 0.5);
    });
    await arrive({ branch: branch.id, tick }).finally(unsubscribe);
    const { frame, realms, languages } = useStore.getState();
    if (stopped() || !frame) return null;
    view.camera?.fit();
    const views = SIGHTS.map(({ layer }) => {
      view.setLayer(layer);
      return pictureOf(view, world);
    });
    return {
      branch: branch.id,
      name: branchName(branch, branches),
      views,
      people: frame.people.length / PERSON_FIELDS,
      settlements: settlementsIn(frame.sites),
      realms,
      languages: languages.length,
    };
  };
  // The second is where the person came from, so that the way back is short.
  const b = await look(pair[1], 0);
  report(0.5);
  const a = b && (await look(pair[0], 0.5));
  return a && { tick, split: sharedUntil(branches, a.branch, b.branch), sides: [a, b] };
}
