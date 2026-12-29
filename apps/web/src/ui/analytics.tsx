import { ACTIVITIES, type Branch, type Frame, PERSON_FIELDS, yearEnd } from '@genesis/protocol';
import { ArrowRight, Download } from 'lucide-react';
import { type PointerEvent, useMemo, useState } from 'react';
import {
  causesOf,
  landmarks,
  MEASURES,
  type Measure,
  MOST_COMPARED,
  readYears,
  roundUp,
  toCompare,
  toCsv,
  valuesOf,
  type Year,
} from '../state/analytics';
import type { Session } from '../state/session';
import { useStore } from '../state/store';
import { axisYears, branchName } from '../state/timeline';
import css from './analytics.module.css';
import shared from './app.module.css';
import { close, Dialog } from './dialogs';
import { causeText } from './words';

const WIDTH = 330;
const HEIGHT = 112;
/** Room for the top label, the years below, and the dot at the end. */
const [TOP, BOTTOM, RIGHT] = [16, 16, 8];
/** Checked for contrast, and for telling them apart with colour blindness. */
export const COLOURS = ['#338ced', '#e76624', '#00a888'];

interface Line {
  branch: Branch;
  name: string;
  colour: string;
  years: Year[];
}

export const short = (value: number) =>
  value < 10_000
    ? Number(value.toFixed(value < 10 ? 1 : 0)).toLocaleString()
    : `${Number((value / 1000).toFixed(value < 100_000 ? 1 : 0)).toLocaleString()}K`;

/** Everything that was counted, over all of history. */
export function AnalyticsDialog({ session }: { session: Session }) {
  const branches = useStore((s) => s.branches);
  const watched = useStore((s) => s.frame?.branch ?? 0);
  const frame = useStore((s) => s.frame);
  // Each timeline keeps its place, and so its colour, while others come and go.
  const [slots, setSlots] = useState<(number | null)[]>(() => toCompare(branches, watched));
  const [hover, setHover] = useState<number | null>(null);
  const [asTable, setAsTable] = useState(false);

  const lines = useMemo(
    () =>
      slots.flatMap((id, slot): Line[] => {
        const branch = branches.find((other) => other.id === id);
        const colour = COLOURS[slot];
        if (!branch || !colour) return [];
        const name = branchName(branch, branches);
        return [{ branch, name, colour, years: readYears(branch.years) }];
      }),
    [branches, slots],
  );
  const span = Math.max(0, ...lines.map(({ years }) => years.length));
  const main = lines.find(({ branch }) => branch.id === watched) ?? lines[0];
  if (!main || span < 2) {
    return (
      <Dialog title="Analytics">
        <p className={shared.hint}>
          There is nothing to compare yet. Let two years pass and look again.
        </p>
      </Dialog>
    );
  }
  const at = Math.min(hover ?? span - 1, span - 1);

  const toggle = (id: number) => {
    const next = [...slots];
    const slot = next.indexOf(id);
    if (slot >= 0) next[slot] = null;
    else {
      const free = Array.from({ length: MOST_COMPARED }, (_, i) => i).find(
        (i) => (next[i] ?? null) === null,
      );
      if (free === undefined) return;
      next[free] = id;
    }
    if (next.some((other) => other !== null)) setSlots(next);
  };
  const travel = (branch: number, year: number) => {
    close();
    session.setPlaying(false);
    // The first day, so that whatever happened that year is still to come.
    session.goTo({ branch, tick: year > 0 ? yearEnd(year - 1) : 0 });
  };

  return (
    <Dialog title="Analytics" wide>
      <div className={css.bar}>
        {branches.length > 1 && (
          <fieldset className={css.lines} aria-label="Timelines to compare">
            {branches.map((branch) => {
              const slot = slots.indexOf(branch.id);
              return (
                <button
                  key={branch.id}
                  type="button"
                  aria-pressed={slot >= 0}
                  disabled={slot < 0 && lines.length >= MOST_COMPARED}
                  onClick={() => toggle(branch.id)}
                >
                  <i style={{ background: COLOURS[slot] ?? 'transparent' }} />
                  {branchName(branch, branches)}
                </button>
              );
            })}
          </fieldset>
        )}
        <label className={css.year}>
          <span>Year {at + 1}</span>
          <input
            type="range"
            aria-label="Year"
            min={0}
            max={span - 1}
            value={at}
            onChange={(event) => setHover(Number(event.target.value))}
          />
        </label>
        <button type="button" className={shared.button} onClick={() => setAsTable(!asTable)}>
          {asTable ? 'Show charts' : 'Show table'}
        </button>
        <button type="button" className={shared.button} onClick={() => save(main)}>
          <Download aria-hidden />
          CSV
        </button>
      </div>

      {asTable ? (
        <Table line={main} />
      ) : (
        <div className={css.charts}>
          {MEASURES.map((measure) => (
            <Chart
              key={measure.title}
              measure={measure}
              lines={lines}
              watched={main.branch.id}
              span={span}
              at={at}
              onHover={setHover}
              onPick={(year) => travel(main.branch.id, Math.min(year, main.years.length - 1))}
            />
          ))}
        </div>
      )}

      <div className={css.below}>
        <section aria-label="Turning points">
          <h3>
            Turning points<small>{lines.length > 1 && main.name}</small>
          </h3>
          <ol className={css.landmarks}>
            {landmarks(main.years).map(({ text, year }) => (
              <li key={text}>
                <button type="button" onClick={() => travel(main.branch.id, year)}>
                  <span>{year + 1}</span>
                  {text}
                  <ArrowRight aria-hidden />
                </button>
              </li>
            ))}
          </ol>
        </section>
        <Bars
          title="Causes of death"
          aside="all years"
          colour={main.colour}
          rows={causesOf(main.years).map(({ cause, count }) => [
            causeText(cause).replace(/^./, (first) => first.toUpperCase()),
            count,
          ])}
        />
        {frame && (
          <Bars
            title="What people do"
            aside="today"
            colour={main.colour}
            rows={activities(frame)}
          />
        )}
      </div>
    </Dialog>
  );
}

interface ChartProps {
  measure: Measure;
  lines: Line[];
  watched: number;
  span: number;
  at: number;
  onHover: (year: number | null) => void;
  onPick: (year: number) => void;
}

function Chart({ measure, lines, watched, span, at, onHover, onPick }: ChartProps) {
  const curves = useMemo(
    () =>
      lines
        .map((line) => ({ ...line, values: valuesOf(measure, line.years) }))
        // The watched timeline lies on top where they overlap.
        .sort((a, b) => Number(a.branch.id === watched) - Number(b.branch.id === watched)),
    [lines, measure, watched],
  );
  const top = roundUp(Math.max(0, ...curves.flatMap(({ values }) => values)));
  const x = (year: number) => (year / (span - 1)) * (WIDTH - RIGHT);
  const y = (value: number) => HEIGHT - BOTTOM - (value / top) * (HEIGHT - TOP - BOTTOM);
  const under = (event: PointerEvent<SVGSVGElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const share = ((event.clientX - box.left) / box.width) * (WIDTH / (WIDTH - RIGHT));
    return Math.round(Math.min(1, Math.max(0, share)) * (span - 1));
  };
  // Centuries hold more years than the chart has pixels. Skip some.
  const step = Math.max(1, Math.floor(span / WIDTH));
  const reading = lines.map(({ branch, name, colour }) => {
    const value = curves.find((curve) => curve.branch.id === branch.id)?.values[at];
    return { name, colour, text: value === undefined ? '–' : short(value) };
  });
  const spoken = reading.map(({ name, text }) => (lines.length > 1 ? `${name}: ${text}` : text));

  return (
    <figure className={css.chart}>
      <figcaption>
        <span>
          <strong>{measure.title}</strong> <small>{measure.unit}</small>
        </span>
        <output>
          {reading.map(({ name, colour, text }) => (
            <span key={name + colour}>
              {lines.length > 1 && <i style={{ background: colour }} />}
              {text}
            </span>
          ))}
        </output>
      </figcaption>
      <svg
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        role="img"
        aria-label={`${measure.title}, year ${at + 1}. ${spoken.join(', ')}.`}
        onPointerMove={(event) => onHover(under(event))}
        onPointerLeave={() => onHover(null)}
        onPointerUp={(event) => {
          // A finger only reads the chart. Turning points and the timeline travel.
          if (event.pointerType === 'mouse') onPick(under(event));
        }}
      >
        <line x1={0} x2={WIDTH} y1={y(top)} y2={y(top)} />
        <line x1={0} x2={WIDTH} y1={y(0)} y2={y(0)} />
        <text x={0} y={y(top) - 4}>
          {short(top)}
        </text>
        {axisYears(yearEnd(span - 1), 5).map(({ year }) => (
          <text key={year} x={x(year - 1)} y={HEIGHT - 2} textAnchor="middle">
            {year}
          </text>
        ))}
        {curves.map(({ branch, colour, values }) => {
          const shown = values.flatMap((value, i) =>
            i % step === 0 || i === values.length - 1
              ? [`${x(i).toFixed(1)},${y(value).toFixed(1)}`]
              : [],
          );
          return <polyline key={branch.id} points={shown.join(' ')} stroke={colour} />;
        })}
        <line className={css.crosshair} x1={x(at)} x2={x(at)} y1={TOP} y2={y(0)} />
        {curves.map(({ branch, colour, values }) => {
          const value = values[at];
          if (value === undefined) return null;
          return <circle key={branch.id} cx={x(at)} cy={y(value)} r={4} fill={colour} />;
        })}
      </svg>
    </figure>
  );
}

/** Amounts side by side, largest first. */
function Bars({
  title,
  aside,
  colour,
  rows,
}: {
  title: string;
  aside: string;
  colour: string;
  rows: [string, number][];
}) {
  const most = Math.max(1, ...rows.map(([, count]) => count));
  const total = rows.reduce((sum, [, count]) => sum + count, 0);
  return (
    <section aria-label={title}>
      <h3>
        {title}
        <small>{aside}</small>
      </h3>
      <ul className={css.bars}>
        {rows.map(([name, count]) => (
          <li key={name} title={`${name}: ${((100 * count) / total).toFixed(1)}% of all`}>
            <span>{name}</span>
            <div>
              <i style={{ width: `${(82 * count) / most}%`, background: colour }} />
              <output>{count.toLocaleString()}</output>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Table({ line }: { line: Line }) {
  const { years } = line;
  const step = Math.max(1, Math.ceil(years.length / 50));
  const columns = MEASURES.map((measure) => ({ measure, values: years.map(measure.of) }));
  return (
    <div className={css.table}>
      <table>
        <caption>
          {line.name}
          {step > 1 && `, every ${step} years. The CSV file has them all.`}
        </caption>
        <thead>
          <tr>
            <th scope="col">Year</th>
            {MEASURES.map(({ title }) => (
              <th key={title} scope="col">
                {title}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {years.flatMap((_, i) =>
            (years.length - 1 - i) % step === 0
              ? [
                  // biome-ignore lint/suspicious/noArrayIndexKey: the index is the year
                  <tr key={i}>
                    <th scope="row">{i + 1}</th>
                    {columns.map(({ measure, values }) => (
                      <td key={measure.title}>{Math.round(values[i] ?? 0).toLocaleString()}</td>
                    ))}
                  </tr>,
                ]
              : [],
          )}
        </tbody>
      </table>
    </div>
  );
}

const DOING: Partial<Record<(typeof ACTIVITIES)[number], string>> = {
  follow: 'Children',
  forage: 'Gathering',
  hunt: 'Hunting',
  fish: 'Fishing',
  farm: 'Farming',
  build: 'Building',
  trade: 'Trading',
  rest: 'Resting',
  talk: 'Talking',
};
const CRAFTS = ['timber', 'ore', 'tools', 'cloth'];
const FIGHTING = ['march', 'fight'];
const ROVING = ['travel', 'explore'];

/** How many people are at each kind of work. */
function activities({ people }: Frame): [string, number][] {
  const counts = new Map<string, number>();
  for (let i = 3; i < people.length; i += PERSON_FIELDS) {
    const activity = ACTIVITIES[people[i] ?? 0] ?? 'rest';
    const name =
      DOING[activity] ??
      (CRAFTS.includes(activity)
        ? 'At a craft'
        : FIGHTING.includes(activity)
          ? 'At war'
          : ROVING.includes(activity)
            ? 'Travelling'
            : 'Keeping warm');
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  return [...counts].sort((a, b) => b[1] - a[1]);
}

function save({ name, years }: Line): void {
  saveText(toCsv(years), `genesis-${name.toLowerCase().replace(/[^\w]+/g, '-')}.csv`);
}

export function saveText(text: string, name: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/csv' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}
