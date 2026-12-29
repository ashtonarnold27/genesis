import type { Realm } from '@genesis/protocol';

/** Which realms two timelines have in common, and which only one of them has. */
export interface Apart<R> {
  both: { realm: R; name: string }[];
  /** For the first and the second timeline. */
  only: [R[], R[]];
}

type Known = Pick<Realm, 'id' | 'name' | 'founded' | 'people'>;

/**
 * Realms are numbered in the order they begin, so after a split the same number
 * can mean two different realms. Only those from before are the same.
 */
export function apart<R extends Known>(a: R[], b: R[], split: number): Apart<R> {
  const bySize = (list: R[]) => list.toSorted((x, y) => y.people - x.people);
  const twin = (realm: R, others: R[]) =>
    realm.founded < split ? others.find(({ id }) => id === realm.id) : undefined;
  return {
    both: bySize(a).flatMap((realm) => {
      const other = twin(realm, b);
      if (!other) return [];
      // Each timeline has gone on speaking in its own way.
      const name = other.name === realm.name ? realm.name : `${realm.name} / ${other.name}`;
      return [{ realm, name }];
    }),
    only: [
      bySize(a).filter((realm) => !twin(realm, b)),
      bySize(b).filter((realm) => !twin(realm, a)),
    ],
  };
}
