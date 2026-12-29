import { yearEnd } from '@genesis/protocol';
import {
  CircleCheck,
  CircleDashed,
  CircleHelp,
  CircleX,
  Download,
  FlaskConical,
  Repeat,
} from 'lucide-react';
import { type PointerEvent, useMemo, useState } from 'react';
import { OUTCOMES, type Outcome } from '../lab/outcomes';
import { QUESTIONS, type Question, seedOf } from '../lab/questions';
import { FEWEST_PAIRS, median } from '../lab/statistics';
import { roundUp } from '../state/analytics';
import {
  claimsOf,
  doneOf,
  type Experiment,
  experimentCsv,
  type Finding,
  findings,
  type Life,
  retest,
  spread,
  startExperiment,
  stopExperiment,
  type Verdict,
} from '../state/lab';
import { RANGES, type Tunable } from '../state/link';
import type { Session } from '../state/session';
import { useStore } from '../state/store';
import { axisYears } from '../state/timeline';
import { COLOURS, saveText, short } from './analytics';
import charts from './analytics.module.css';
import shared from './app.module.css';
import { Dialog, TUNING } from './dialogs';
import css from './experiments.module.css';
import { Slider } from './slider';
import { retestText, shiftText, summary } from './words';

const WORLDS = [12, 24, 48] as const;
const YEARS = [60, 100, 150] as const;

/** Asks one question of many worlds, and shows whether the answer is luck. */
export function ExperimentsDialog({ session }: { session: Session }) {
  const experiment = useStore((s) => s.experiment);
  const [question, setQuestion] = useState<Question>(experiment?.question ?? firstQuestion);
  const [worlds, setWorlds] = useState<number>(experiment?.lives.length ?? 12);
  const [years, setYears] = useState<number>(experiment?.years ?? 60);
  const own = question.id === 'own';
  return (
    <Dialog title="Experiments" wide>
      <p className={shared.hint}>
        One world can go any way by luck. Put a question to many, and see what holds in most of
        them.
      </p>
      <fieldset className={css.questions} aria-label="Question" disabled={experiment?.running}>
        {QUESTIONS.map((one) => (
          <button
            key={one.id}
            type="button"
            aria-pressed={one.id === question.id}
            onClick={() => setQuestion(one)}
          >
            {one.ask}
          </button>
        ))}
        <button type="button" aria-pressed={own} onClick={() => own || setQuestion(ownQuestion())}>
          Ask your own
        </button>
      </fieldset>
      {own ? (
        <OwnQuestion disabled={experiment?.running ?? false} onChange={setQuestion} />
      ) : (
        <p className={css.about}>{question.about}</p>
      )}
      <div className={css.start}>
        <Choice label="Worlds" values={WORLDS} value={worlds} onPick={setWorlds} />
        <Choice label="Years" values={YEARS} value={years} onPick={setYears} />
        {experiment?.running ? (
          <button type="button" className={shared.button} onClick={stopExperiment}>
            Stop
          </button>
        ) : (
          <button
            type="button"
            className={`${shared.button} ${shared.primary}`}
            onClick={() => startExperiment(question, worlds, years)}
          >
            <FlaskConical aria-hidden />
            Run
          </button>
        )}
      </div>
      {experiment && <Progress experiment={experiment} />}
      {experiment && <Results experiment={experiment} session={session} />}
    </Dialog>
  );
}

const [firstQuestion] = QUESTIONS as [Question];

function Choice({
  label,
  values,
  value,
  onPick,
}: {
  label: string;
  values: readonly number[];
  value: number;
  onPick: (value: number) => void;
}) {
  const running = useStore((s) => s.experiment?.running ?? false);
  return (
    <fieldset className={css.choice} disabled={running}>
      <legend>{label}</legend>
      {values.map((one) => (
        <button key={one} type="button" aria-pressed={one === value} onClick={() => onPick(one)}>
          {one}
        </button>
      ))}
    </fieldset>
  );
}

/** Two values that are well apart, but not at the very ends. */
function apart(key: Tunable): [number, number] {
  const { min, max, step } = RANGES[key];
  const at = (share: number) => {
    const value = Math.round((share * (max - min)) / step) * step + min;
    return Number(value.toFixed(2));
  };
  return [at(0.25), at(0.75)];
}

function ownQuestion(key: Tunable = 'warmth', values?: readonly [number, number]): Question {
  const tuning = TUNING.find((one) => one.key === key);
  const [a, b] = values ?? apart(key);
  const text = tuning?.text ?? String;
  const label = tuning?.label ?? key;
  return {
    id: 'own',
    ask: `${label}: ${text(a)} or ${text(b)}?`,
    about: '',
    arms: [
      { name: text(a), settings: { [key]: a } },
      { name: text(b), settings: { [key]: b } },
    ],
    from: 0,
  };
}

/** Two values of any setting that a world is made with. */
function OwnQuestion({
  disabled,
  onChange,
}: {
  disabled: boolean;
  onChange: (question: Question) => void;
}) {
  const [key, setKey] = useState<Tunable>('warmth');
  const [values, setValues] = useState(() => apart('warmth'));
  const tuning = TUNING.find((one) => one.key === key);
  const change = (next: Tunable, pair: [number, number]) => {
    setKey(next);
    setValues(pair);
    onChange(ownQuestion(next, pair));
  };
  return (
    <fieldset className={css.own} aria-label="Your question" disabled={disabled}>
      <label>
        What differs
        <select
          value={key}
          onChange={(event) => {
            const next = event.target.value as Tunable;
            change(next, apart(next));
          }}
        >
          {TUNING.map((one) => (
            <option key={one.key} value={one.key}>
              {one.label}
            </option>
          ))}
        </select>
      </label>
      {(['Here', 'There'] as const).map((label, side) => (
        <Slider
          key={label}
          label={label}
          {...RANGES[key]}
          value={values[side] ?? 0}
          text={tuning?.text(values[side] ?? 0) ?? ''}
          onChange={(value) => change(key, side === 0 ? [value, values[1]] : [values[0], value])}
        />
      ))}
    </fieldset>
  );
}

function Progress({ experiment }: { experiment: Experiment }) {
  const { lives, running, startedAt, question } = experiment;
  const done = doneOf(experiment);
  const finished = lives.filter((pair) => pair !== null).length;
  if (!running) {
    if (finished === lives.length) return null;
    return (
      <p className={css.state} role="status">
        Stopped after {finished} of {lives.length} worlds. Whoever stops when they like what they
        see fools themselves, so take this as a hint.
      </p>
    );
  }
  const left = done > 0.03 ? ((Date.now() - startedAt) / done) * (1 - done) : null;
  return (
    <div className={css.state}>
      <p>
        <strong>{question.ask}</strong> {finished} of {lives.length} worlds have been lived.{' '}
        {left !== null && `${durationText(left)} left.`} You can close this and come back.
      </p>
      <div
        className={shared.progress}
        role="progressbar"
        aria-label="Experiment"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.floor(100 * done)}
      >
        <i style={{ transform: `scaleX(${done})` }} />
      </div>
    </div>
  );
}

const durationText = (ms: number) =>
  ms < 90_000 ? `${Math.ceil(ms / 10_000) * 10} seconds` : `${Math.round(ms / 60_000)} minutes`;

function Results({ experiment, session }: { experiment: Experiment; session: Session }) {
  const { lives, question, running, first, claims } = experiment;
  const [asTable, setAsTable] = useState(false);
  const [hover, setHover] = useState<number | null>(null);
  const known = useMemo(() => lives.filter((pair) => pair !== null), [lives]);
  const found = useMemo(() => findings(known, claims), [known, claims]);
  if (known.length === 0) return null;
  const visit = (life: Life) => session.open(life.settings, { snapshot: life.snapshot });
  // Looking at every new world and stopping when it suits would find "clear"
  // differences in anything. So there are no verdicts before the end.
  const complete = !running && known.length === lives.length;
  const [a, b] = question.arms;
  const isRetest = claims.length > 0;
  const canRetest = complete && !isRetest && claimsOf(found).length > 0;
  return (
    <section aria-label="Results">
      <div className={css.head}>
        <p>
          {!complete
            ? 'Each dot is a world.'
            : isRetest
              ? retestText(found, claims)
              : summary(found, question)}
        </p>
        <span className={css.key}>
          {[a, b].map(({ name }, side) => (
            <span key={name}>
              <i style={{ background: COLOURS[side] }} />
              {name}
            </span>
          ))}
        </span>
        {canRetest && (
          <button
            type="button"
            className={shared.button}
            title="Tests only what came out clear, in worlds that had no part in it"
            onClick={() => retest(experiment, found)}
          >
            <Repeat aria-hidden />
            Check in fresh worlds
          </button>
        )}
        <button type="button" className={shared.button} onClick={() => setAsTable(!asTable)}>
          {asTable ? 'Show charts' : 'Show table'}
        </button>
        <button
          type="button"
          className={shared.button}
          onClick={() => saveText(experimentCsv(experiment), `genesis-${question.id}.csv`)}
        >
          <Download aria-hidden />
          CSV
        </button>
      </div>
      {asTable ? (
        <Table experiment={experiment} onVisit={visit} />
      ) : (
        <div className={charts.charts}>
          <Course known={known} question={question} />
          {OUTCOMES.map((outcome, i) => (
            <Strip
              key={outcome.title}
              outcome={outcome}
              lives={lives}
              first={first}
              finding={found[i] ?? null}
              verdict={complete ? (found[i]?.verdict ?? null) : null}
              hover={hover}
              onHover={setHover}
              onVisit={visit}
            />
          ))}
        </div>
      )}
      <p className={shared.hint}>
        {known.length < FEWEST_PAIRS
          ? `It takes ${FEWEST_PAIRS} worlds or more to tell anything from luck.`
          : isRetest
            ? 'These worlds had no part in the first answer, and only what came out clear there is tested. A small difference may be real and still not show again.'
            : 'Ranges hold the true difference with 95% confidence. “Clear” makes up for asking about eight things at once.'}{' '}
        Click a dot to go to that world on its last day.
      </p>
    </section>
  );
}

const WIDTH = 330;
const HEIGHT = 112;
const [TOP, BOTTOM, SIDE] = [16, 16, 8];

/** People over the years: the median of all worlds, and the middle half of them. */
function Course({ known, question }: { known: [Life, Life][]; question: Question }) {
  const sides = useMemo(
    () =>
      [0, 1].map((side) =>
        spread(
          known.map((pair) => pair[side as 0 | 1].years),
          (year) => year.alive,
        ),
      ),
    [known],
  );
  const span = Math.min(...sides.map((side) => side.length));
  const top = roundUp(Math.max(1, ...sides.flatMap((side) => side.map(({ high }) => high))));
  const x = (year: number) => (year / Math.max(1, span - 1)) * (WIDTH - SIDE);
  const y = (value: number) => HEIGHT - BOTTOM - (value / top) * (HEIGHT - TOP - BOTTOM);
  const line = (points: [number, number][]) =>
    points.map(([year, value]) => `${x(year).toFixed(1)},${y(value).toFixed(1)}`).join(' ');
  const ends = sides.map((side) => side.at(-1)?.middle ?? 0);
  return (
    <figure className={charts.chart}>
      <figcaption>
        <span>
          <strong>People over time</strong> <small>median, and the middle half</small>
        </span>
      </figcaption>
      <svg
        className={css.course}
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        role="img"
        aria-label={`People over ${span} years. ${question.arms
          .map(({ name }, side) => `${name}: ${short(ends[side] ?? 0)} at the end`)
          .join(', ')}.`}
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
        {sides.map((side, i) => (
          <g key={question.arms[i]?.name}>
            <polygon
              fill={COLOURS[i]}
              points={`${line(side.map(({ high }, year) => [year, high]))} ${line(
                side.map(({ low }, year): [number, number] => [year, low]).reverse(),
              )}`}
            />
            <polyline
              stroke={COLOURS[i]}
              points={line(side.map(({ middle }, year) => [year, middle]))}
            />
          </g>
        ))}
      </svg>
    </figure>
  );
}

const VERDICTS: Record<Verdict, { text: string; icon: typeof CircleCheck }> = {
  clear: { text: 'Clear', icon: CircleCheck },
  maybe: { text: 'May be luck', icon: CircleHelp },
  none: { text: 'No sign', icon: CircleDashed },
  held: { text: 'Held up', icon: CircleCheck },
  failed: { text: 'Did not hold up', icon: CircleX },
};

interface StripProps {
  outcome: Outcome;
  lives: Experiment['lives'];
  first: number;
  finding: Finding | null;
  verdict: Verdict | null;
  hover: number | null;
  onHover: (world: number | null) => void;
  onVisit: (life: Life) => void;
}

const ROWS = [34, 74] as const;

/** Every world as two dots that belong together, one on each side's row. */
function Strip({ outcome, lives, first, finding, verdict, hover, onHover, onVisit }: StripProps) {
  const pairs = useMemo(
    () =>
      lives.flatMap((pair, world) =>
        pair ? [{ world, pair, values: pair.map((life) => outcome.of(life.years)) }] : [],
      ),
    [lives, outcome],
  );
  const top = roundUpFine(Math.max(...pairs.flatMap(({ values }) => values)));
  const x = (value: number) => SIDE + (value / top) * (WIDTH - 2 * SIDE);
  const places = ROWS.map((_, side) => dodge(pairs.map(({ values }) => x(values[side] ?? 0))));
  const medians = ROWS.map((_, side) => median(pairs.map(({ values }) => values[side] ?? 0)));
  const under = (event: PointerEvent<SVGSVGElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const at = ((event.clientX - box.left) / box.width) * WIDTH;
    const side = (event.clientY - box.top) / box.height < 0.52 ? 0 : 1;
    const far = ({ values }: { values: number[] }) => Math.abs(x(values[side] ?? 0) - at);
    const nearest = pairs.toSorted((p, q) => far(p) - far(q))[0];
    return nearest && far(nearest) < 14 ? { ...nearest, side } : null;
  };
  const looked = pairs.find(({ world }) => world === hover);
  const Icon = verdict && VERDICTS[verdict].icon;
  return (
    <figure className={charts.chart}>
      <figcaption>
        <span>
          <strong>{outcome.title}</strong> <small>{outcome.unit}</small>
        </span>
        {verdict && Icon && (
          <span className={css.verdict} data-verdict={verdict}>
            <Icon aria-hidden />
            {VERDICTS[verdict].text}
          </span>
        )}
      </figcaption>
      <svg
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        role="img"
        aria-label={`${outcome.title}: ${medians.map(short).join(' against ')}, in the middle of ${pairs.length} worlds.`}
        onPointerMove={(event) => onHover(under(event)?.world ?? null)}
        onPointerLeave={() => onHover(null)}
        onPointerUp={(event) => {
          // A finger only reads the chart. The table has buttons to go anywhere.
          const found = event.pointerType === 'mouse' ? under(event) : null;
          const life = found?.pair[found.side as 0 | 1];
          if (life) onVisit(life);
        }}
      >
        {ROWS.map((row) => (
          <line key={row} x1={0} x2={WIDTH} y1={row} y2={row} />
        ))}
        {pairs.map(({ world, values: [a = 0, b = 0] }, i) => (
          <line
            key={world}
            className={css.tie}
            data-seen={world === hover || undefined}
            x1={x(a)}
            y1={ROWS[0] + (places[0]?.[i] ?? 0)}
            x2={x(b)}
            y2={ROWS[1] + (places[1]?.[i] ?? 0)}
          />
        ))}
        {ROWS.map((row, side) =>
          pairs.map(({ world, values }, i) => (
            <circle
              key={`${row} ${world}`}
              className={css.dot}
              data-seen={world === hover || undefined}
              cx={x(values[side] ?? 0)}
              cy={row + (places[side]?.[i] ?? 0)}
              r={3.5}
              fill={COLOURS[side]}
            />
          )),
        )}
        {ROWS.map((row, side) => (
          <g key={row}>
            <line
              className={css.median}
              x1={x(medians[side] ?? 0)}
              x2={x(medians[side] ?? 0)}
              y1={row - 15}
              y2={row + 15}
            />
            <text
              className={css.reading}
              x={x(medians[side] ?? 0)}
              y={side === 0 ? row - 19 : row + 26}
              textAnchor={anchor(x(medians[side] ?? 0))}
            >
              {short(medians[side] ?? 0)}
            </text>
          </g>
        ))}
        <text x={0} y={HEIGHT - 2}>
          0
        </text>
        <text x={WIDTH} y={HEIGHT - 2} textAnchor="end">
          {short(top)}
        </text>
      </svg>
      <p className={css.shift}>
        {looked
          ? `${seedOf(first + looked.world)}: ${looked.values.map(short).join(' against ')}`
          : finding
            ? shiftText(finding.comparison, outcome)
            : `${pairs.length} ${pairs.length === 1 ? 'world' : 'worlds'} so far`}
      </p>
    </figure>
  );
}

/** Small rates need a finer scale than counts of things. */
const roundUpFine = (value: number) => (value > 5 ? roundUp(value) : roundUp(value * 1000) / 1000);

/** Moves dots off the row where they would lie on top of each other. */
function dodge(xs: readonly number[]): number[] {
  const lanes = [0, -6, 6, -12, 12];
  const ends = lanes.map(() => Number.NEGATIVE_INFINITY);
  const moved = xs.map(() => 0);
  for (const i of xs.map((_, i) => i).sort((p, q) => (xs[p] ?? 0) - (xs[q] ?? 0))) {
    const x = xs[i] ?? 0;
    const free = ends.findIndex((end) => x - end >= 6);
    // A crowd fills all lanes. The rest lie on top of it.
    const lane = free < 0 ? i % lanes.length : free;
    ends[lane] = x;
    moved[i] = lanes[lane] ?? 0;
  }
  return moved;
}

const anchor = (x: number) => (x < 20 ? 'start' : x > WIDTH - 20 ? 'end' : 'middle');

function Table({
  experiment: { lives, first, question },
  onVisit,
}: {
  experiment: Experiment;
  onVisit: (life: Life) => void;
}) {
  return (
    <div className={charts.table}>
      <table>
        <thead>
          <tr>
            <th scope="col">World</th>
            <th scope="col">Side</th>
            {OUTCOMES.map(({ title }) => (
              <th key={title} scope="col">
                {title}
              </th>
            ))}
            <th scope="col">Go there</th>
          </tr>
        </thead>
        <tbody>
          {lives.flatMap((pair, world) =>
            (pair ?? []).map((life, side) => {
              const name = question.arms[side]?.name ?? '';
              return (
                <tr key={`${seedOf(first + world)} ${name}`}>
                  <th scope="row">{seedOf(first + world)}</th>
                  <td>{name}</td>
                  {OUTCOMES.map(({ title, of }) => (
                    <td key={title}>{short(of(life.years))}</td>
                  ))}
                  <td>
                    <button
                      type="button"
                      className={css.visit}
                      aria-label={`Go to ${seedOf(first + world)}, ${name}`}
                      onClick={() => onVisit(life)}
                    >
                      Visit
                    </button>
                  </td>
                </tr>
              );
            }),
          )}
        </tbody>
      </table>
    </div>
  );
}
