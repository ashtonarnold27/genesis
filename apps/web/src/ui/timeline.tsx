import {
  type Branch,
  type Change,
  DAYS_PER_YEAR,
  dateFromTick,
  seasonName,
} from '@genesis/protocol';
import {
  BookOpen,
  Clapperboard,
  GitBranchPlus,
  Pencil,
  RotateCcw,
  SkipForward,
  SquareSplitHorizontal,
  StepBack,
  StepForward,
  Trash2,
} from 'lucide-react';
import {
  type KeyboardEvent,
  memo,
  type PointerEvent,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';
import { canFilm } from '../film/recorder';
import type { Session } from '../state/session';
import { useStore } from '../state/store';
import {
  aliveOn,
  axisYears,
  branchName,
  curveOf,
  endOf,
  isPast,
  playhead,
} from '../state/timeline';
import { TOOLS } from '../state/tools';
import shared from './app.module.css';
import css from './timeline.module.css';

const DISASTERS: ReadonlySet<string> = new Set(
  TOOLS.find(({ group }) => group === 'Disasters')?.tools.map(({ deed }) => deed),
);
const ROW = 38;
/** The population curve leaves this much room above and below itself. */
const PAD = 5;
/** A young world does not stretch its few days over the whole width. */
const LEAST_SPAN = 12 * DAYS_PER_YEAR;

const when = (tick: number) => {
  const { year, month } = dateFromTick(tick);
  return `Year ${year}, ${seasonName(month).toLowerCase()}`;
};

/** All of history at a glance. Drag to travel through it. */
export function TimelinePanel({ session }: { session: Session }) {
  const open = useStore((s) => s.timelineOpen);
  return open ? <Panel session={session} /> : null;
}

function Panel({ session }: { session: Session }) {
  const frame = useStore((s) => s.frame);
  const branches = useStore((s) => s.branches);
  const scrub = useStore((s) => s.scrub);
  const bound = useStore((s) => s.bound);
  const past = useStore(isPast);
  const [hover, setHover] = useState<number | null>(null);
  const [track, width] = useWidth<HTMLDivElement>();
  const rows = useMemo(() => inOrder(branches), [branches]);
  const most = useMemo(() => Math.max(1, ...branches.flatMap((b) => b.alive)), [branches]);
  const at = playhead({ scrub, bound, frame });
  if (!frame || !at) return null;

  const span = Math.max(LEAST_SPAN, ...branches.map((branch) => endOf(branch, frame)));
  const x = (tick: number) => (tick / span) * width;
  const looking = hover ?? at.tick;
  const current = branches.find((branch) => branch.id === at.branch);
  const end = current ? endOf(current, frame) : 0;

  const tickUnder = (event: PointerEvent) => {
    const box = track.current?.getBoundingClientRect();
    if (!box) return 0;
    const share = (event.clientX - box.left) / box.width;
    return Math.round(Math.min(1, Math.max(0, share)) * span);
  };
  const hold = (branch: number, tick: number) => {
    const line = branches.find((other) => other.id === branch);
    if (line) session.scrub({ branch, tick: Math.min(tick, endOf(line, frame)) });
  };
  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    const row = Math.floor((event.clientY - event.currentTarget.getBoundingClientRect().top) / ROW);
    event.currentTarget.setPointerCapture(event.pointerId);
    hold(rows[row]?.id ?? at.branch, tickUnder(event));
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const tick = tickUnder(event);
    if (event.pointerType === 'mouse') setHover(tick);
    if (scrub) hold(scrub.branch, tick);
  };
  const onKeyDown = (event: KeyboardEvent) => {
    const years = { ArrowLeft: -1, ArrowRight: 1, PageDown: -10, PageUp: 10 }[event.key];
    if (years !== undefined) session.stepYears(years);
    else if (event.key === 'Home') session.goTo({ branch: at.branch, tick: 0 });
    else if (event.key === 'End') session.goToLatest();
    else return;
    event.preventDefault();
  };

  return (
    <section
      data-covers="bottom"
      className={`${shared.panel} ${css.timeline}`}
      aria-label="Timeline"
    >
      <div className={css.head}>
        <p className={css.when}>
          <strong>{when(looking)}</strong>{' '}
          <span>
            {frame.heading !== null && !scrub
              ? 'Travelling there'
              : past || scrub
                ? 'Watching the past'
                : 'Latest day'}
          </span>
        </p>
        <div className={css.tools}>
          <Tool name="Back a year" icon={StepBack} run={() => session.stepYears(-1)} />
          <Tool name="Forward a year" icon={StepForward} run={() => session.stepYears(1)} />
          <Tool
            name="Go to the latest day"
            icon={SkipForward}
            run={() => session.goToLatest()}
            off={!past}
          />
          <Tool
            name="Replay from the beginning"
            icon={RotateCcw}
            run={() => session.replay()}
            text="Replay"
          />
          {canFilm() && (
            <Tool
              name="Make a film of this timeline"
              icon={Clapperboard}
              run={() => void session.studio.film()}
              text="Film"
            />
          )}
          <Tool
            name="Write a book about this timeline"
            icon={BookOpen}
            run={() => void session.studio.book()}
            text="Book"
          />
          {branches.length > 1 && (
            <Tool
              name="Compare this timeline with another"
              icon={SquareSplitHorizontal}
              run={() => void session.studio.compare()}
              text="Compare"
            />
          )}
          <Tool
            name="Start a new timeline here"
            icon={GitBranchPlus}
            run={() => session.fork()}
            text="Branch here"
          />
        </div>
      </div>
      <div className={css.lanes}>
        <ul className={css.labels}>
          {rows.map((branch) => (
            <Label
              key={branch.id}
              session={session}
              branch={branch}
              name={branchName(branch, branches)}
              current={branch.id === at.branch}
              alive={aliveOn(branch, looking, frame)}
              removable={
                branch.parent !== null && !branches.some((other) => other.parent === branch.id)
              }
              onPick={() => session.goTo({ branch: branch.id, tick: at.tick })}
            />
          ))}
        </ul>
        <div
          ref={track}
          className={css.track}
          style={{ height: rows.length * ROW }}
          role="slider"
          tabIndex={0}
          aria-label="Point in history"
          aria-valuemin={0}
          aria-valuemax={end}
          aria-valuenow={Math.min(at.tick, end)}
          aria-valuetext={when(at.tick)}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={() => session.endScrub()}
          onPointerCancel={() => session.endScrub()}
          onPointerLeave={() => setHover(null)}
          onKeyDown={onKeyDown}
        >
          {width > 0 && (
            <svg width={width} height={rows.length * ROW} aria-hidden="true">
              {rows.map((branch, row) => (
                <Lane
                  key={branch.id}
                  branch={branch}
                  top={row * ROW}
                  /* How far up the parent's lane is. */
                  rise={(row - rows.findIndex((other) => other.id === branch.parent)) * ROW}
                  scale={width / span}
                  most={most}
                  end={endOf(branch, frame)}
                  seen={branch.id === at.branch ? at.tick : null}
                />
              ))}
              {hover !== null && !scrub && (
                <line className={css.hover} x1={x(hover)} x2={x(hover)} y1={0} y2="100%" />
              )}
              <line className={css.playhead} x1={x(at.tick)} x2={x(at.tick)} y1={0} y2="100%" />
              <circle
                className={css.handle}
                cx={x(at.tick)}
                cy={(rows.findIndex((branch) => branch.id === at.branch) + 1) * ROW - PAD}
                r={5}
              />
            </svg>
          )}
        </div>
      </div>
      <div className={css.axis} aria-hidden="true">
        {axisYears(span, Math.max(2, width / 80)).map(({ year, tick }) => (
          <span key={year} style={{ left: x(tick) }}>
            {year}
          </span>
        ))}
      </div>
    </section>
  );
}

/** Every branch comes right after the one it left, latest split first. */
function inOrder(branches: Branch[]): Branch[] {
  const below = (parent: number | null): Branch[] =>
    branches
      .filter((branch) => branch.parent === parent)
      .sort((a, b) => b.fork - a.fork || a.id - b.id)
      .flatMap((branch) => [branch, ...below(branch.id)]);
  return below(null);
}

interface LaneProps {
  branch: Branch;
  top: number;
  rise: number;
  /** Pixels per day. */
  scale: number;
  most: number;
  end: number;
  /** The day being watched on this branch, or null while watching another. */
  seen: number | null;
}

/** One branch: how many people lived, and what was done to their world. */
const Lane = memo(function Lane({ branch, top, rise, scale, most, end, seen }: LaneProps) {
  const clip = useId();
  const base = top + ROW - PAD;
  const [left, right] = [branch.fork * scale, end * scale];
  const area = useMemo(() => {
    const points = curveOf(branch);
    const last = points.at(-1);
    if (!last) return null;
    const line = [...points, [end, last[1]] as const]
      .map(([tick, alive]) => {
        const y = base - (alive / most) * (ROW - 2 * PAD);
        return `${(tick * scale).toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' L');
    return { line: `M${line}`, fill: `M${left},${base} L${line} L${right},${base} Z` };
  }, [branch, base, most, scale, end, left, right]);
  // Only what was done on this branch. The rest is drawn on its parent.
  const changes = new Map<string, Change>();
  for (const change of branch.changes) {
    // A stroke of the brush is many changes, and one mark is enough for it.
    if (change.tick >= branch.fork) changes.set(`${change.tick} ${change.kind}`, change);
  }
  const shape = area && (
    <>
      <path className={css.fill} d={area.fill} />
      <path className={css.line} d={area.line} />
    </>
  );
  return (
    <g>
      {branch.parent !== null && (
        <path className={css.stem} d={`M${left},${base - rise} V${base}`} />
      )}
      <path className={css.ground} d={`M${left},${base} H${right}`} />
      <g className={css.unseen}>{shape}</g>
      {seen !== null && (
        <>
          <clipPath id={clip}>
            <rect x={0} y={top} width={Math.max(0, seen * scale)} height={ROW} />
          </clipPath>
          <g clipPath={`url(#${clip})`}>{shape}</g>
        </>
      )}
      {[...changes].map(([key, { tick, kind }]) => (
        <circle
          key={key}
          className={DISASTERS.has(kind) ? css.disaster : css.change}
          cx={tick * scale}
          cy={base}
          r={2.5}
        />
      ))}
    </g>
  );
});

interface LabelProps {
  session: Session;
  branch: Branch;
  name: string;
  current: boolean;
  alive: number | null;
  removable: boolean;
  onPick: () => void;
}

function Label({ session, branch, name, current, alive, removable, onPick }: LabelProps) {
  const [editing, setEditing] = useState(false);
  if (editing) {
    const finish = (value: string) => {
      setEditing(false);
      if (value.trim() !== name) session.renameBranch(branch.id, value);
    };
    return (
      <li>
        <input
          ref={(input) => input?.select()}
          className={css.rename}
          defaultValue={name}
          maxLength={40}
          aria-label="Name of this timeline"
          onBlur={(event) => finish(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') finish(event.currentTarget.value);
            else if (event.key === 'Escape') setEditing(false);
          }}
        />
      </li>
    );
  }
  return (
    <li>
      <button
        type="button"
        className={css.pick}
        aria-pressed={current}
        aria-label={`Watch ${name}`}
        title={name}
        onClick={onPick}
      >
        <span>{name}</span>
        <output>{alive === null ? '–' : alive.toLocaleString()}</output>
      </button>
      {current && (
        <button
          type="button"
          className={css.small}
          aria-label={`Rename ${name}`}
          title="Rename"
          onClick={() => setEditing(true)}
        >
          <Pencil aria-hidden />
        </button>
      )}
      {current && removable && (
        <button
          type="button"
          className={css.small}
          aria-label={`Delete ${name}`}
          title="Delete"
          onClick={() => session.removeBranch(branch.id)}
        >
          <Trash2 aria-hidden />
        </button>
      )}
    </li>
  );
}

interface ToolProps {
  name: string;
  icon: typeof StepBack;
  run: () => void;
  off?: boolean;
  text?: string;
}

function Tool({ name, icon: Icon, run, off = false, text }: ToolProps) {
  return (
    <button
      type="button"
      className={shared.button}
      aria-label={name}
      title={name}
      disabled={off}
      onClick={run}
    >
      <Icon aria-hidden />
      {text && <span>{text}</span>}
    </button>
  );
}

/** The width of an element, kept up to date. */
function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    if (!ref.current) return;
    const observer = new ResizeObserver(([entry]) => setWidth(entry?.contentRect.width ?? 0));
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);
  return [ref, width] as const;
}
