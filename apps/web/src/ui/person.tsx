import { type Citizen, NEEDS, PERSON_FIELDS, type Spot, TIES, type Who } from '@genesis/protocol';
import { Crosshair, Network, X } from 'lucide-react';
import type { ReactNode } from 'react';
import type { Session } from '../state/session';
import { useStore } from '../state/store';
import css from './app.module.css';
import {
  agoText,
  type Consideration,
  character,
  considerations,
  dayText,
  doing,
  livelihood,
  momentText,
  optionName,
  scoreOf,
  speechText,
} from './words';

/** Everything about the selected person, led by why they do what they do. */
export function PersonPanel({ session }: { session: Session }) {
  const citizen = useStore((s) => s.frame?.citizen ?? null);
  const people = useStore((s) => s.frame?.people);
  const tick = useStore((s) => s.frame?.tick ?? 0);
  const person = useStore((s) => s.person);
  const following = useStore((s) => s.following);
  if (person === null || citizen?.who.id !== person) return null;

  const grown = citizen.carer === null;
  const at = positionOf(people, person) ?? citizen.goal;
  const link = (who: Who) => <PersonLink session={session} who={who} />;
  return (
    <aside
      data-covers="right"
      className={`${css.panel} ${css.right} ${css.person}`}
      aria-label="Selected person"
    >
      <div className={css.placeHead}>
        <h2>{citizen.who.name}</h2>
        <button
          type="button"
          className={css.button}
          aria-label="Follow"
          title="Keep them in view"
          aria-pressed={following}
          onClick={() => session.setFollowing(!following)}
        >
          <Crosshair aria-hidden />
        </button>
        <button
          type="button"
          className={css.button}
          aria-label="Close"
          onClick={() => session.selectPerson(null)}
        >
          <X aria-hidden />
        </button>
      </div>
      <p className={css.today}>
        {citizen.age === 0 ? 'Newborn' : `${citizen.age} years old`}, of the {citizen.band} people.{' '}
        {character(citizen.traits)}.
      </p>
      <p className={css.doing}>{doing(citizen)}</p>
      {livelihood(citizen) && <p className={css.today}>{livelihood(citizen)}</p>}
      <div className={css.scroll}>
        {grown && citizen.options.length > 0 && <Why citizen={citizen} at={at} tick={tick} />}
        <Section title="Needs">
          <ul className={css.needs}>
            {NEEDS.map((name, i) => (
              <Meter key={name} name={name} level={citizen.needs[i] ?? 0} />
            ))}
          </ul>
          <p className={css.note}>
            Carries {citizen.stock.toFixed(1)} days of food
            {citizen.children > 0 && `, and looks after ${count(citizen.children, 'child')}`}.{' '}
            {citizen.sick ? 'Ill with the plague.' : health(citizen.health)}
          </p>
        </Section>
        {citizen.bonds.length > 0 && (
          <Section title="People">
            <ul className={css.rows}>
              {citizen.bonds.map(({ who, tie, warmth }) => (
                <li key={who.id}>
                  {link(who)}
                  <span>{TIES[tie] === 'Friend' && warmth < 0.3 ? 'Acquaintance' : TIES[tie]}</span>
                </li>
              ))}
            </ul>
          </Section>
        )}
        <Section title="Speech">
          <p className={css.note}>{speechText(citizen.speech)}</p>
        </Section>
        {citizen.places.length > 0 && (
          <Section title="Places they remember">
            <ul className={css.rows}>
              {citizen.places.slice(0, 5).map((place) => (
                <li key={place.spot.join()}>
                  <span className={css.strong}>{supply(place.bounty)}</span>
                  <span>
                    {place.toldBy ? <>heard from {link(place.toldBy)}</> : 'seen'}{' '}
                    {agoText(tick - place.seen)}
                  </span>
                </li>
              ))}
            </ul>
          </Section>
        )}
        <button
          type="button"
          className={css.meet}
          onClick={() => session.openFamily(citizen.who.id)}
        >
          <Network aria-hidden />
          Family tree
        </button>
        <Section title="Life so far">
          <ol className={css.story}>
            {citizen.events.toReversed().map(({ day, moment, other, idea }) => (
              <li key={`${day}-${moment}-${other?.id ?? 0}`}>
                <span className={css.strong}>{momentText(moment, other?.name ?? null, idea)}</span>
                <span>{dayText(day)}</span>
              </li>
            ))}
            {citizen.events.length === 0 && <li>Nothing of note has happened yet.</li>}
          </ol>
        </Section>
      </div>
    </aside>
  );
}

/** The decision exactly as the engine weighed it. */
function Why({ citizen, at, tick }: { citizen: Citizen; at: Spot; tick: number }) {
  const [chosen, ...others] = citizen.options;
  if (!chosen) return null;
  return (
    <Section title="Why" aside={`decided ${agoText(tick - citizen.decided)}`}>
      <p className={css.choice}>
        <span>{optionName(chosen, citizen, at)}</span>
        <Score weights={chosen.weights} />
      </p>
      <Weights reasons={considerations(chosen)} />
      {others.length > 0 && <h4 className={css.also}>Also considered</h4>}
      {others.map((option) => (
        <p key={`${option.activity}-${option.goal.join()}`} className={css.other}>
          <span>{optionName(option, citizen, at)}</span>
          <Score weights={option.weights} />
        </p>
      ))}
    </Section>
  );
}

/** What spoke for a decision, to the right, and against it, to the left. */
export function Weights({ reasons }: { reasons: Consideration[] }) {
  const most = Math.max(...reasons.map(({ weight }) => Math.abs(weight)), 0.01);
  return (
    <ul className={css.reasons}>
      {reasons.map(({ name, weight }) => (
        <li key={name} className={weight < 0 ? css.against : undefined}>
          <span>{name}</span>
          <i>
            <b style={{ width: `${(Math.abs(weight) / most) * 50}%` }} />
          </i>
          <output>{signed(weight)}</output>
        </li>
      ))}
    </ul>
  );
}

const signed = (value: number) => `${value < 0 ? '−' : '+'}${Math.abs(value).toFixed(2)}`;

export function Score({ weights }: { weights: number[] }) {
  return <output>{scoreOf(weights).toFixed(2).replace('-', '−')}</output>;
}

export function Section(props: { title: string; aside?: string; children: ReactNode }) {
  return (
    <section className={css.section}>
      <h3>
        {props.title}
        {props.aside && <small>{props.aside}</small>}
      </h3>
      {props.children}
    </section>
  );
}

function Meter({ name, level }: { name: string; level: number }) {
  const state = level > 0.75 ? 'desperate' : level > 0.45 ? 'pressing' : 'fine';
  return (
    <li data-state={state}>
      <span>{name}</span>
      <i role="img" aria-label={`${name}: ${Math.round(level * 100)}%`}>
        <b style={{ width: `${level * 100}%` }} />
      </i>
    </li>
  );
}

export function PersonLink({ session, who }: { session: Session; who: Who }) {
  const alive = useStore((s) => positionOf(s.frame?.people, who.id) !== null);
  return (
    <button
      type="button"
      className={css.link}
      title={alive ? undefined : 'No longer alive. Opens their family tree.'}
      onClick={() => (alive ? session.selectPerson(who.id, true) : session.openFamily(who.id))}
    >
      {who.name}
    </button>
  );
}

const count = (n: number, noun: 'child') =>
  n === 1 ? `one ${noun}` : `${n} ${noun === 'child' ? 'children' : noun}`;

function health(value: number): string {
  if (value > 0.9) return 'In good health.';
  return value > 0.5 ? 'In poor health.' : 'Close to death.';
}

function supply(bounty: number): string {
  if (bounty > 2.6) return 'Plenty of food';
  if (bounty > 1.4) return 'Some food';
  return 'Little food';
}

/** People arrive ordered by id, so a binary search finds anyone. */
export function positionOf(people: Float32Array | undefined, id: number): Spot | null {
  if (!people) return null;
  let low = 0;
  let high = people.length / PERSON_FIELDS - 1;
  while (low <= high) {
    const middle = (low + high) >> 1;
    const found = people[middle * PERSON_FIELDS] ?? 0;
    if (found === id)
      return [people[middle * PERSON_FIELDS + 1] ?? 0, people[middle * PERSON_FIELDS + 2] ?? 0];
    if (found < id) low = middle + 1;
    else high = middle - 1;
  }
  return null;
}
