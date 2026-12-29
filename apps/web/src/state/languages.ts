import type { Language } from '@genesis/protocol';

/** Two branches that were one once, or a single language. */
export type Kinship =
  { language: number } | { apart: number; children: [Kinship, Kinship]; size: number };

const sizeOf = (one: Kinship) => ('language' in one ? 1 : one.size);

/**
 * Guesses how languages split from each other, from their words alone: again
 * and again, the two groups that are most alike on average become one. This is
 * how linguists began, before they had better ways. The result is a guess here
 * too, because neighbours borrow from each other whatever their ancestry.
 */
export function familyTree(languages: readonly Pick<Language, 'alike'>[]): Kinship | null {
  let groups = languages.map((_, i) => ({ kin: { language: i } as Kinship, members: [i] }));
  const between = (a: readonly number[], b: readonly number[]) => {
    let total = 0;
    for (const i of a) for (const j of b) total += 1 - (languages[i]?.alike[j] ?? 0);
    return total / (a.length * b.length);
  };
  while (groups.length > 1) {
    let best = { a: 0, b: 1, apart: Number.POSITIVE_INFINITY };
    for (const [a, one] of groups.entries()) {
      for (const [b, other] of groups.entries()) {
        if (b <= a) continue;
        const apart = between(one.members, other.members);
        if (apart < best.apart) best = { a, b, apart };
      }
    }
    const [one, other] = [groups[best.a], groups[best.b]];
    if (!one || !other) break;
    const size = sizeOf(one.kin) + sizeOf(other.kin);
    const joined = {
      kin: { apart: best.apart, children: [one.kin, other.kin], size } as Kinship,
      members: [...one.members, ...other.members],
    };
    groups = [joined, ...groups.filter((_, i) => i !== best.a && i !== best.b)];
  }
  return groups[0]?.kin ?? null;
}

/** Languages from top to bottom, so that no lines of the tree cross. */
export function orderOf(tree: Kinship | null): number[] {
  if (!tree) return [];
  return 'language' in tree ? [tree.language] : tree.children.flatMap(orderOf);
}

/** Lines of a tree that grows from the left, with one row for each language. */
export function linesOf(tree: Kinship | null, width: number, row: number): string[] {
  const lines: string[] = [];
  let rows = 0;
  const across = (apart: number) => width * (1 - Math.min(1, apart));
  const draw = (one: Kinship): { x: number; y: number } => {
    if ('language' in one) return { x: width, y: (rows++ + 0.5) * row };
    const [a, b] = [draw(one.children[0]), draw(one.children[1])];
    const x = across(one.apart);
    lines.push(`M${a.x},${a.y}H${x}V${b.y}H${b.x}`);
    return { x, y: (a.y + b.y) / 2 };
  };
  if (tree) draw(tree);
  return lines;
}

/**
 * Which words go back to one root. For each word, gives every language the
 * first language that says it with the same root, or null if it is alone.
 */
export function cognates(languages: readonly Pick<Language, 'words'>[]): (number | null)[][] {
  const words = languages[0]?.words.length ?? 0;
  return Array.from({ length: words }, (_, word) => {
    const roots = languages.map((language) => language.words[word]?.root);
    return roots.map((root) =>
      roots.filter((other) => other === root).length > 1 ? roots.indexOf(root) : null,
    );
  });
}
