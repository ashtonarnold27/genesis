import {
  type Branch,
  type Change,
  type ClimateChange,
  DAYS_PER_YEAR,
  type Frame,
  PERSON_FIELDS,
  yearEnd,
  yearsBy,
} from '@genesis/protocol';
import type { Moment } from './store';
import { toolFor } from './tools';

/** Changes this soon after a split still count as what the branch is about. */
const SETTLING_DAYS = 90;

const find = (branches: Branch[], id: number | null) => branches.find((other) => other.id === id);

/** The latest day of a branch. Between messages, the frame is further along. */
export function endOf(branch: Branch, frame: Frame | null): number {
  return frame?.branch === branch.id ? Math.max(branch.end, frame.tick) : branch.end;
}

/**
 * Where the playhead belongs. The worker answers a little later than it is
 * asked, and by then a person may have moved on, so what they want comes first.
 */
export function playhead({
  scrub,
  bound,
  frame,
}: {
  scrub: Moment | null;
  bound: Moment | null;
  frame: Frame | null;
}): Moment | null {
  if (scrub ?? bound) return scrub ?? bound;
  return frame && { branch: frame.branch, tick: frame.heading ?? frame.tick };
}

/** Whether later days of the watched branch are already known. */
export function isPast({ frame, branches }: { frame: Frame | null; branches: Branch[] }): boolean {
  const branch = find(branches, frame?.branch ?? null);
  return frame !== null && branch !== undefined && frame.tick < branch.end;
}

/** Two branches are the same on every day before this one. */
export function sharedUntil(branches: Branch[], a: number, b: number): number {
  const reach = new Map<number, number>();
  let until = Number.POSITIVE_INFINITY;
  for (let line = find(branches, a); line; line = find(branches, line.parent)) {
    reach.set(line.id, until);
    until = Math.min(until, line.fork);
  }
  until = Number.POSITIVE_INFINITY;
  for (let line = find(branches, b); line; line = find(branches, line.parent)) {
    const other = reach.get(line.id);
    if (other !== undefined) return Math.min(until, other);
    until = Math.min(until, line.fork);
  }
  return 0;
}

/**
 * The day to compare two timelines on: the one being watched, if both have got
 * there and are no longer the same. Otherwise the last that both have lived.
 */
export function dayFor(
  { branches, frame }: { branches: Branch[]; frame: Frame },
  a: Branch,
  b: Branch,
): number {
  const last = Math.min(endOf(a, frame), endOf(b, frame));
  const apart = frame.tick > sharedUntil(branches, a.id, b.id);
  return apart && frame.tick <= last ? frame.tick : last;
}

/** Which timeline to hold against this one: the one it left, or its latest offshoot. */
export function rivalOf(branches: Branch[], branch: Branch): Branch | undefined {
  return find(branches, branch.parent) ?? branches.findLast(({ parent }) => parent === branch.id);
}

/** What a person called a branch, or else what makes it different. */
export function branchName(branch: Branch, branches: Branch[]): string {
  if (branch.name) return branch.name;
  const parent = find(branches, branch.parent);
  if (!parent) return 'Original';
  const before = climateOn(parent.changes, branch.fork);
  const after = climateOn(branch.changes, branch.fork + SETTLING_DAYS);
  const parts: string[] = [];
  const warmer = Math.round((after.warmth - before.warmth) * 10) / 10;
  if (warmer !== 0) parts.push(`${Math.abs(warmer)}° ${warmer > 0 ? 'warmer' : 'colder'}`);
  if (after.rainfall !== before.rainfall) {
    if (after.rainfall === 0) parts.push('no rain');
    else if (before.rainfall === 0) parts.push('rain returns');
    else {
      const change = Math.round((after.rainfall / before.rainfall - 1) * 100);
      if (change !== 0) parts.push(`${Math.abs(change)}% ${change > 0 ? 'more' : 'less'} rain`);
    }
  }
  const acts = branch.changes.filter(
    ({ kind, tick }) =>
      kind !== 'climate' && tick >= branch.fork && tick <= branch.fork + SETTLING_DAYS,
  );
  const marks = [...new Set(acts.map(({ kind }) => toolFor(kind)?.mark ?? kind))];
  parts.push(...marks.slice(0, 2));
  if (marks.length > 2) parts.push('and more');
  return parts.join(', ') || `Timeline ${branch.id + 1}`;
}

function climateOn(changes: Change[], tick: number): Pick<ClimateChange, 'warmth' | 'rainfall'> {
  const climates = changes.filter((change) => change.kind === 'climate');
  return climates.findLast((change) => change.tick <= tick) ?? { warmth: 0, rainfall: 1 };
}

/** People alive on a branch at about this day, or null if it never got there. */
export function aliveOn(branch: Branch, tick: number, frame: Frame | null): number | null {
  if (tick > endOf(branch, frame)) return null;
  if (frame && tick === frame.tick && branch.id === frame.branch)
    return frame.people.length / PERSON_FIELDS;
  return branch.alive[Math.max(0, yearsBy(tick) - 1)] ?? null;
}

/** `day, people` along a branch, starting where it left its parent. */
export function curveOf(branch: Branch): [tick: number, alive: number][] {
  const { alive, fork } = branch;
  const points = alive.map((people, year): [number, number] => [yearEnd(year), people]);
  // Begin on the parent's curve instead of at the next new year.
  const next = points.findIndex(([tick]) => tick > fork);
  const after = points[next];
  const before = points[next - 1] ?? after;
  if (!after || !before) return points.at(-1) ? [[fork, points.at(-1)?.[1] ?? 0]] : [];
  const share = after === before ? 0 : (fork - before[0]) / (after[0] - before[0]);
  return [[fork, before[1] + (after[1] - before[1]) * share], ...points.slice(next)];
}

const STEPS = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000];

/** Round years for an axis, at most `most` of them. The first year is 1. */
export function axisYears(span: number, most: number): { year: number; tick: number }[] {
  const years = span / DAYS_PER_YEAR;
  const step = STEPS.find((size) => years / size <= most) ?? 10_000;
  const marks: { year: number; tick: number }[] = [];
  for (let year = step === 1 ? 2 : step; yearEnd(year - 2) <= span; year += step) {
    marks.push({ year, tick: yearEnd(year - 2) });
  }
  return marks;
}
