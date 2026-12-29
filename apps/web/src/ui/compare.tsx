import type { Realm } from '@genesis/protocol';
import { ChevronsLeftRight } from 'lucide-react';
import { useState } from 'react';
import { type Comparison, SIGHTS, type Side } from '../compare/gather';
import { apart } from '../compare/realms';
import type { Session } from '../state/session';
import { useStore } from '../state/store';
import { branchName } from '../state/timeline';
import css from './compare.module.css';
import { Dialog } from './dialogs';
import { RealmBanner } from './realm';
import { compareText, dayText } from './words';

/** Two timelines on the same day, with one map laid over the other. */
export function CompareDialog({ session }: { session: Session }) {
  const comparison = useStore((s) => s.comparison);
  if (!comparison) return null;
  return (
    <Dialog title="Two timelines" wide>
      <p className={css.lead}>{compareText(comparison)}</p>
      <div className={css.columns}>
        <div>
          <Maps comparison={comparison} />
        </div>
        <div>
          <Numbers comparison={comparison} />
          <Realms comparison={comparison} />
          <Others session={session} comparison={comparison} />
        </div>
      </div>
    </Dialog>
  );
}

function Maps({ comparison: { sides, tick } }: { comparison: Comparison }) {
  const [sight, setSight] = useState(0);
  const [split, setSplit] = useState(50);
  const [a, b] = sides;
  const picture = (side: typeof a) => (
    <img src={side.views[sight] ?? ''} alt={`${side.name}, ${dayText(tick).toLowerCase()}`} />
  );
  return (
    <>
      <fieldset className={css.sights} aria-label="What to compare">
        {SIGHTS.map(({ layer, name }, i) => (
          <button key={layer} type="button" aria-pressed={i === sight} onClick={() => setSight(i)}>
            {name}
          </button>
        ))}
      </fieldset>
      <div className={css.maps} style={{ '--split': `${split}%` } as React.CSSProperties}>
        {picture(b)}
        <div className={css.over}>{picture(a)}</div>
        <span className={css.name}>{a.name}</span>
        <span className={`${css.name} ${css.right}`}>{b.name}</span>
        <i className={css.edge} aria-hidden="true">
          <ChevronsLeftRight />
        </i>
        <input
          type="range"
          min={0}
          max={100}
          step={0.5}
          value={split}
          aria-label={`How much of ${a.name} is shown`}
          aria-valuetext={`${Math.round(split)}%`}
          onChange={(event) => setSplit(Number(event.target.value))}
        />
      </div>
    </>
  );
}

/** Realms named in each list, the largest first. */
const MOST = 6;

const ROWS: [name: string, read: (side: Side) => number][] = [
  ['People', (side) => side.people],
  ['Settlements', (side) => side.settlements],
  ['Realms', (side) => side.realms.length],
  ['Languages', (side) => side.languages],
];

function Numbers({ comparison: { sides } }: { comparison: Comparison }) {
  const [a, b] = sides;
  return (
    <table className={css.numbers}>
      <thead>
        <tr>
          <td />
          <th scope="col">{a.name}</th>
          <th scope="col">{b.name}</th>
        </tr>
      </thead>
      <tbody>
        {ROWS.map(([name, read]) => (
          <tr key={name}>
            <th scope="row">{name}</th>
            <td>{read(a).toLocaleString()}</td>
            <td>{read(b).toLocaleString()}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Which realms made it in both, and which exist only on one side. */
function Realms({ comparison: { sides, split } }: { comparison: Comparison }) {
  const [a, b] = sides;
  const { both, only } = apart(a.realms, b.realms, split);
  const named = (realms: Realm[]) => realms.map((realm) => ({ realm, name: realm.name }));
  const groups = [
    { title: 'In both', realms: both },
    { title: `Only in ${a.name}`, realms: named(only[0]) },
    { title: `Only in ${b.name}`, realms: named(only[1]) },
  ].filter(({ realms }) => realms.length > 0);
  return groups.map(({ title, realms }) => (
    <section key={title} className={css.realms} aria-label={title}>
      <h3>{title}</h3>
      <ul>
        {realms.slice(0, MOST).map(({ realm, name }) => (
          <li key={realm.id}>
            <RealmBanner realm={realm} height={18} />
            {name}
          </li>
        ))}
        {realms.length > MOST && <li>and {realms.length - MOST} more</li>}
      </ul>
    </section>
  ));
}

/** Where there are more than two timelines, any other can take the place. */
function Others({ session, comparison }: { session: Session; comparison: Comparison }) {
  const branches = useStore((s) => s.branches);
  const watched = useStore((s) => s.frame?.branch);
  const shown = comparison.sides.map(({ branch }) => branch);
  const others = branches.filter(({ id }) => id !== watched && !shown.includes(id));
  if (others.length === 0) return null;
  return (
    <p className={css.others}>
      Compare with
      {others.map((branch) => (
        <button
          key={branch.id}
          type="button"
          onClick={() => void session.studio.compare(branch.id)}
        >
          {branchName(branch, branches)}
        </button>
      ))}
    </p>
  );
}
