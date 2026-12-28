import { YEAR_FIELDS, type YearField } from '@genesis/protocol';
import { House, ScrollText, UserSearch } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { Session } from '../state/session';
import { useStore } from '../state/store';
import css from './app.module.css';
import { toCss } from './realm';
import { annalText } from './words';

const WIDTH = 252;
const HEIGHT = 64;
/** Room for the line's end marker and half its width. */
const EDGE = 4;
const CAUSES = [
  'hunger',
  'thirst',
  'cold',
  'injury',
  'illness',
  'age',
  'plague',
  'disaster',
  'war',
] as const;

type Year = Record<YearField, number>;

/** How everyone is doing. Shown while no place or person is selected. */
export function PopulationPanel({ session }: { session: Session }) {
  const alive = useStore((s) => (s.frame?.people.length ?? 0) / 4);
  const ill = useStore((s) => s.frame?.ill ?? 0);
  const dust = useStore((s) => s.frame?.dust ?? 0);
  const history = useStore((s) => s.history);
  const busy = useStore((s) => s.selection !== null || s.person !== null || s.realm !== null);
  const years = useMemo(() => readYears(history), [history]);
  if (busy) return null;

  const recent = years.slice(-10);
  const total = (field: YearField) => recent.reduce((sum, year) => sum + year[field], 0);
  const births = total('births');
  const deaths = CAUSES.map((cause) => ({ cause, count: total(cause) })).sort(
    (a, b) => b.count - a.count,
  );
  const lost = deaths.reduce((sum, { count }) => sum + count, 0);
  const latest = years.at(-1);
  const worst = deaths[0]?.cause;
  const span = recent.length === 1 ? 'last year' : `last ${recent.length} years`;
  return (
    <aside className={`${css.panel} ${css.right} ${css.population}`} aria-label="Population">
      <h2 className={css.panelTitle}>People</h2>
      <p className={css.headline}>{alive.toLocaleString()}</p>
      {ill > 0 && <p className={css.ill}>{ill.toLocaleString()} ill with the plague</p>}
      {dust > 0.03 && (
        <p className={css.note}>
          {dust > 0.3 ? 'Ash and dust darken the sky.' : 'A veil of dust dims the sun.'}
        </p>
      )}
      {years.length > 1 && <Chart years={years} />}
      {recent.length > 0 && (
        <dl className={css.facts}>
          <div>
            <dt>Births, {span}</dt>
            <dd>{births.toLocaleString()}</dd>
          </div>
          <div>
            <dt>Deaths, {span}</dt>
            <dd>{lost.toLocaleString()}</dd>
          </div>
          {latest && latest.settlements > 0 && (
            <div>
              <dt>Settlements</dt>
              <dd>{latest.settlements.toLocaleString()}</dd>
            </div>
          )}
          {latest && latest.farmers > 0 && (
            <div>
              <dt>Know how to farm</dt>
              <dd>{latest.farmers.toLocaleString()}</dd>
            </div>
          )}
          {latest && latest.crafters > 0 && (
            <div>
              <dt>Known for a craft</dt>
              <dd>{latest.crafters.toLocaleString()}</dd>
            </div>
          )}
          {latest && latest.traded > 0 && (
            <div>
              <dt>Traded last year</dt>
              <dd>{latest.traded.toLocaleString()} days of food</dd>
            </div>
          )}
          {lost > 0 && (
            <div>
              <dt>Most died of</dt>
              <dd>{worst === 'age' ? 'old age' : worst === 'disaster' ? 'a disaster' : worst}</dd>
            </div>
          )}
        </dl>
      )}
      <Politics session={session} />
      {latest && latest.settlements > 0 && (
        <button type="button" className={css.meet} onClick={() => session.visitLargest()}>
          <House aria-hidden />
          Visit the largest settlement
        </button>
      )}
      {alive > 0 ? (
        <button type="button" className={css.meet} onClick={() => session.meetSomeone()}>
          <UserSearch aria-hidden />
          Meet someone
        </button>
      ) : (
        <p className={css.today}>Nobody is left. The land goes on without them.</p>
      )}
    </aside>
  );
}

/** The largest realms, and the latest news of them. */
function Politics({ session }: { session: Session }) {
  const realms = useStore((s) => s.realms);
  const latest = useStore((s) => s.annals.at(-1));
  if (!latest) return null;
  const largest = realms.toSorted((a, b) => b.people - a.people).slice(0, 4);
  return (
    <section className={css.politics} aria-label="Realms">
      <h3>
        Realms<small>{realms.length}</small>
      </h3>
      <ul>
        {largest.map((realm) => (
          <li key={realm.id}>
            <button type="button" onClick={() => session.selectRealm(realm.id)}>
              <i style={{ background: toCss(realm.id) }} />
              {realm.name}
              <span>{realm.people.toLocaleString()}</span>
            </button>
          </li>
        ))}
      </ul>
      <p className={css.note}>{annalText(latest)}</p>
      <button
        type="button"
        className={css.meet}
        onClick={() => useStore.setState({ dialog: 'chronicle' })}
      >
        <ScrollText aria-hidden />
        Read the chronicle
      </button>
    </section>
  );
}

function readYears(history: Uint32Array | null): Year[] {
  if (!history) return [];
  const width = YEAR_FIELDS.length;
  return Array.from(
    { length: history.length / width },
    (_, i) =>
      Object.fromEntries(
        YEAR_FIELDS.map((field, k) => [field, history[i * width + k] ?? 0]),
      ) as Year,
  );
}

/** Population over the whole of history, with a readout under the pointer. */
function Chart({ years }: { years: Year[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const most = Math.max(...years.map((year) => year.alive), 1);
  const x = (i: number) => EDGE + (i / (years.length - 1)) * (WIDTH - 2 * EDGE);
  const y = (value: number) => HEIGHT - EDGE - (value / most) * (HEIGHT - 2 * EDGE);
  // Centuries hold more years than the chart has pixels. Skip some.
  const step = Math.max(1, Math.floor(years.length / WIDTH));
  const shown = years.flatMap((year, i) =>
    i % step === 0 || i === years.length - 1
      ? [`${x(i).toFixed(1)},${y(year.alive).toFixed(1)}`]
      : [],
  );
  const at = hover ?? years.length - 1;
  const value = years[at]?.alive ?? 0;
  return (
    <figure className={css.chart}>
      <svg
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        role="img"
        aria-label={`Population by year. ${value.toLocaleString()} at the end of year ${at + 1}, at most ${most.toLocaleString()}.`}
        onPointerMove={(event) => {
          const box = event.currentTarget.getBoundingClientRect();
          const share = (event.clientX - box.left) / box.width;
          const i = Math.round(share * (years.length - 1));
          setHover(Math.min(years.length - 1, Math.max(0, i)));
        }}
        onPointerLeave={() => setHover(null)}
      >
        <path d={`M${x(0)},${HEIGHT} L${shown.join(' L')} L${x(years.length - 1)},${HEIGHT} Z`} />
        <polyline points={shown.join(' ')} />
        {hover !== null && <line x1={x(at)} x2={x(at)} y1={0} y2={HEIGHT} />}
        <circle cx={x(at)} cy={y(value)} r={3} />
      </svg>
      <figcaption>
        <span>Year {at + 1}</span>
        <span>{value.toLocaleString()} people</span>
      </figcaption>
    </figure>
  );
}
