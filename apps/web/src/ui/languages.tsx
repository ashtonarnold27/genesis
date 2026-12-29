import { CONCEPTS, type Language, PERSON_FIELDS } from '@genesis/protocol';
import { tongueColour } from '@genesis/renderer';
import { Table2 } from 'lucide-react';
import { type CSSProperties, useEffect, useMemo, useRef } from 'react';
import { cognates, familyTree, linesOf, orderOf } from '../state/languages';
import type { Session } from '../state/session';
import { useStore } from '../state/store';
import shared from './app.module.css';
import { Dialog } from './dialogs';
import css from './languages.module.css';
import { shareText } from './words';

/** The size of a row of the table and the width of the tree, in pixels. */
const ROW = 46;
const TREE = 92;

const colourOf = ({ tint }: Language) =>
  `rgb(${tongueColour(...tint)
    .map(Math.round)
    .join(' ')})`;

const useSpeakers = () => useStore((s) => (s.frame?.people.length ?? 0) / PERSON_FIELDS);

/** The same ten words in every language, and what they say about its past. */
export function LanguagesDialog({ session }: { session: Session }) {
  const spoken = useStore((s) => s.languages);
  const alive = useSpeakers();
  const { languages, lines, related } = useMemo(() => {
    const tree = familyTree(spoken);
    const languages = orderOf(tree).flatMap((i) => spoken[i] ?? []);
    return { languages, lines: linesOf(tree, TREE, ROW), related: cognates(languages) };
  }, [spoken]);
  return (
    <Dialog title="Languages" wide>
      <p className={shared.hint}>
        Children learn from their parents, now and then a word or a sound changes, and people pick
        up what they hear. Words in one colour go back to the same root. The tree is a guess from
        these words alone.
      </p>
      <div className={css.scroll}>
        <table className={css.table} style={{ '--row': `${ROW}px` } as CSSProperties}>
          <thead>
            <tr>
              <td style={{ minWidth: TREE }} />
              <th scope="col">Language</th>
              {CONCEPTS.map((concept) => (
                <th key={concept} scope="col">
                  {concept}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {languages.map((language, i) => (
              <tr key={language.spot.join()}>
                {i === 0 && (
                  <td rowSpan={languages.length} className={css.tree}>
                    <svg
                      width={TREE}
                      height={ROW * languages.length}
                      role="img"
                      aria-label="How the languages may be related"
                    >
                      {lines.map((line) => (
                        <path key={line} d={line} />
                      ))}
                    </svg>
                  </td>
                )}
                <th scope="row">
                  <button
                    type="button"
                    title={language.town ? `Most of all in ${language.town}` : undefined}
                    onClick={() => session.visitLanguage(language)}
                  >
                    <i style={{ background: colourOf(language) }} />
                    <span>
                      {language.name}
                      <small>{shareText(language.speakers, alive)}</small>
                    </span>
                  </button>
                </th>
                {language.words.map((word, k) => {
                  const family = related[k]?.[i] ?? null;
                  const first = family === null ? undefined : languages[family];
                  return (
                    <td
                      key={CONCEPTS[k]}
                      style={first && ({ '--family': colourOf(first) } as CSSProperties)}
                      data-related={first !== undefined || undefined}
                    >
                      {word.text}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Dialog>
  );
}

/** What the colours of the language layer stand for. */
export function LanguageLegend() {
  const languages = useStore((s) => s.languages);
  const alive = useSpeakers();
  const legend = useRef<HTMLElement>(null);
  const any = languages.length > 0;
  // In a low window it would start out below the edge of the panel, unnoticed.
  useEffect(() => {
    if (any) legend.current?.scrollIntoView({ block: 'nearest' });
  }, [any]);
  if (!any) return null;
  return (
    <section
      ref={legend}
      className={`${shared.legend} ${css.legend}`}
      aria-label="Languages spoken"
    >
      <ul>
        {languages.slice(0, 5).map((language) => (
          <li key={language.spot.join()}>
            <i style={{ background: colourOf(language) }} />
            {language.name}
            <span>{shareText(language.speakers, alive)}</span>
          </li>
        ))}
      </ul>
      <button
        type="button"
        className={shared.button}
        aria-label="Compare"
        onClick={() => useStore.setState({ dialog: 'languages' })}
      >
        <Table2 aria-hidden />
        <span>Compare</span>
      </button>
    </section>
  );
}
