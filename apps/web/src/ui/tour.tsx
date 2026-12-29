import { SITE_FIELDS } from '@genesis/protocol';
import { ArrowRight, Signpost } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { Session } from '../state/session';
import { useStore } from '../state/store';
import { decline, startTour } from '../state/tour';
import shared from './app.module.css';
import css from './tour.module.css';

interface Step {
  title: string;
  text: string;
  /** What the step is about, as a selector. Without one, it is the whole map. */
  about?: string;
  /** Leaves a step out while the world has nothing to show for it. */
  when?: () => boolean;
  enter?: (session: Session) => void;
}

const largestRealm = () => {
  const { realms } = useStore.getState();
  return realms.toSorted((a, b) => b.people - a.people)[0];
};

/** Shows the country around the largest realm, or else the whole map. */
function overlook(session: Session): void {
  const seat = largestRealm()?.capital;
  if (seat) session.overlook(seat);
  else session.fit();
}

const STEPS: readonly Step[] = [
  {
    title: 'Nobody designed this',
    text: 'Plates collided and raised the mountains. Wind carried the rain. Then 120 people arrived, and everything since has come from what each of them decided to do. Every amber light is people.',
    enter: (session) => {
      session.setLayer('terrain');
      overlook(session);
      session.setSpeed(0);
    },
  },
  {
    title: 'Everyone has reasons',
    text: 'This is one of them. They have needs, a character, friends and a memory that can be wrong. Under “Why” is each option they weighed, with the numbers that decided it.',
    about: '[aria-label="Selected person"]',
    when: () => (useStore.getState().frame?.people.length ?? 0) > 0,
    enter: (session) => session.meetSomeone(),
  },
  {
    title: 'Villages grow where life is good',
    text: 'Fields, homes and stores belong to a place, and good soil keeps people there. Each village values goods by what it has and what it lacks. Traders carry the difference on foot, and wear the paths.',
    about: '[aria-label="Selected place"]',
    when: () =>
      Boolean(useStore.getState().frame?.sites.some((n, i) => i % SITE_FIELDS === 8 && n > 0)),
    enter: (session) => session.visitLargest(),
  },
  {
    title: 'Some take to the sea',
    text: 'Somebody who lived on fish once thought of a boat. Their children learned it from them, then a weaver made a sail, and now goods and families cross the water. Storms take some of them.',
    when: () => useStore.getState().harbours.length > 0,
    enter: (session) => {
      void session.select(null);
      session.setSpeed(1);
      session.setPlaying(true);
      session.visitHarbour();
    },
  },
  {
    title: 'Realms rise and fall',
    text: 'Villages choose leaders. Leaders weigh trust, trade, need and ambition before they make a pact or go to war, and you can read their reasons here. Towns that lose patience break away.',
    about: '[aria-label="Selected realm"]',
    when: () => largestRealm() !== undefined,
    enter: (session) => {
      session.setSpeed(0);
      overlook(session);
      session.selectRealm(largestRealm()?.id ?? null);
    },
  },
  {
    title: 'Every shore has its own words',
    text: 'Children learn to talk from their parents, and now and then a word or a sound changes. Settlers far apart stop understanding each other, traders pick up words, and towns are named in what is spoken there.',
    about: '[aria-label="Languages spoken"]',
    when: () => useStore.getState().languages.length > 1,
    enter: (session) => {
      session.selectRealm(null);
      session.setLayer('tongues');
      session.fit();
    },
  },
  {
    title: 'Go back, and change it',
    text: 'Drag along the timeline to any day that has passed. It is simulated again, exactly as it was. Change something there, and a second history grows beside the first.',
    about: '[aria-label="Timeline"]:is(section)',
    enter: (session) => {
      session.selectRealm(null);
      session.setLayer('terrain');
      if (!useStore.getState().timelineOpen) session.toggleTimeline();
    },
  },
  {
    title: 'Play with the weather, and worse',
    text: 'Paint mountains and seas, send rain or drought, or let a volcano loose. Nothing is scripted to follow. People cope, move away or die for the same reasons as always.',
    about: '[aria-label="Shape the world"]',
  },
  {
    title: 'See the whole story in numbers',
    text: 'Analytics charts everything that was counted, year by year, and holds one timeline against another.',
    about: '[aria-label="Analytics"]',
  },
  {
    title: 'Now grow your own',
    text: 'Any word becomes a world, and the same word always gives the same one. Let a few decades pass, and see who turns up.',
    about: '[aria-label="New world"]',
  },
];

export function Tour({ session }: { session: Session }) {
  const tour = useStore((s) => s.tour);
  // The banner of a family takes the same place, and matters more.
  const invited = useStore((s) => s.invited && !s.kinShown);
  if (tour !== null) return <Stop key={tour} session={session} index={tour} />;
  return invited ? <Invitation session={session} /> : null;
}

function Invitation({ session }: { session: Session }) {
  const showcase = useStore((s) => s.showcase);
  const [loading, setLoading] = useState(false);
  return (
    <section className={`${shared.panel} ${css.invitation}`} aria-label="Guided tour">
      <p>
        <strong>New here?</strong>{' '}
        {showcase
          ? 'Tour a world that has already lived through 270 years.'
          : 'Take a short tour of what you can do.'}
      </p>
      <div>
        <button type="button" className={shared.button} onClick={decline}>
          Not now
        </button>
        <button
          type="button"
          className={`${shared.button} ${shared.primary}`}
          disabled={loading}
          onClick={() => {
            setLoading(true);
            void startTour(session);
          }}
        >
          <Signpost aria-hidden />
          {loading ? 'Loading' : 'Take the tour'}
        </button>
      </div>
    </section>
  );
}

const CARD = { width: 348, height: 236 };
const GAP = 16;

interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** Beside what it is about, on whichever side has room. */
export function placeCard(box: Box | null, width: number, height: number) {
  const across = (left: number) => Math.min(Math.max(GAP, left), width - CARD.width - GAP);
  const down = (top: number) => Math.min(Math.max(GAP, top), height - CARD.height - GAP);
  if (!box) return { left: across((width - CARD.width) / 2), top: down(height * 0.58) };
  const middle = across(box.left + box.width / 2 - CARD.width / 2);
  if (box.left > CARD.width + 2 * GAP && box.height > CARD.height) {
    return { left: box.left - CARD.width - GAP, top: down(box.top + 24) };
  }
  if (box.top > CARD.height + 2 * GAP) {
    return { left: middle, top: box.top - CARD.height - GAP };
  }
  return { left: middle, top: down(box.top + box.height + GAP) };
}

function Stop({ session, index }: { session: Session; index: number }) {
  const step = STEPS[index];
  const next = STEPS.findIndex(({ when }, i) => i > index && (when?.() ?? true));
  const [box, setBox] = useState<Box | null>(null);
  const go = useRef<HTMLButtonElement>(null);
  const end = () => useStore.setState({ tour: null });

  useEffect(() => {
    step?.enter?.(session);
    go.current?.focus();
  }, [session, step]);

  // Panels open, grow and move with the world, so this keeps looking.
  useLayoutEffect(() => {
    const look = () => {
      const target = step?.about ? document.querySelector(step.about) : null;
      const found = target?.getBoundingClientRect();
      const { left = 0, top = 0, width = 0, height = 0 } = found ?? {};
      setBox((old) => {
        if (width === 0) return null;
        const same =
          old?.left === left && old.top === top && old.width === width && old.height === height;
        return same ? old : { left, top, width, height };
      });
    };
    look();
    const timer = setInterval(look, 120);
    return () => clearInterval(timer);
  }, [step]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      useStore.setState({ tour: null });
    };
    addEventListener('keydown', onKey, true);
    return () => removeEventListener('keydown', onKey, true);
  }, []);

  if (!step) return null;
  const last = next < 0;
  return (
    <>
      {box && (
        <div
          className={css.ring}
          style={{
            left: box.left - 4,
            top: box.top - 4,
            width: box.width + 8,
            height: box.height + 8,
          }}
        />
      )}
      <section
        className={`${shared.panel} ${css.card}`}
        style={placeCard(box, innerWidth, innerHeight)}
        aria-label="Guided tour"
        aria-live="polite"
      >
        <h2>{step.title}</h2>
        <p>{step.text}</p>
        <div className={css.actions}>
          <span role="img" aria-label={`Step ${index + 1} of ${STEPS.length}`}>
            {STEPS.map(({ title }, i) => (
              <i key={title} data-done={i <= index || undefined} />
            ))}
          </span>
          {!last && (
            <button type="button" className={shared.button} onClick={end}>
              Skip
            </button>
          )}
          <button
            ref={go}
            type="button"
            className={`${shared.button} ${shared.primary}`}
            onClick={() => (last ? end() : useStore.setState({ tour: next }))}
          >
            {last ? 'Done' : 'Next'}
            {!last && <ArrowRight aria-hidden />}
          </button>
        </div>
      </section>
    </>
  );
}
