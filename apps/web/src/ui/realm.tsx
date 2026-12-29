import { type Realm, STANCES } from '@genesis/protocol';
import { bannerUrl } from '@genesis/renderer';
import { Castle, Network, X } from 'lucide-react';
import type { Session } from '../state/session';
import { useStore } from '../state/store';
import css from './app.module.css';
import { PersonLink, Score, Section, Weights } from './person';
import {
  bannerText,
  dayText,
  ideasText,
  motives,
  policyText,
  realmTitle,
  trustText,
} from './words';

/** The banner of a realm. Its name always stands beside it. */
export const RealmBanner = ({ realm, height = 22 }: { realm: Realm; height?: number }) => (
  <img
    className={css.banner}
    src={bannerUrl(realm)}
    alt=""
    width={(height * 5) / 6}
    height={height}
  />
);

/** Everything about one realm: who rules it, whom it trusts, and why it acts. */
export function RealmPanel({ session }: { session: Session }) {
  const id = useStore((s) => s.realm);
  const realm = useStore((s) => s.realms.find((one) => one.id === id));
  if (id === null) return null;
  return (
    <aside
      data-covers="right"
      className={`${css.panel} ${css.right} ${css.person}`}
      aria-label="Selected realm"
    >
      <div className={css.placeHead}>
        <h2 className={css.realmName}>
          {realm && <RealmBanner realm={realm} height={44} />}
          {realm ? realmTitle(realm) : 'A fallen realm'}
        </h2>
        <button
          type="button"
          className={css.button}
          aria-label="Close"
          onClick={() => session.selectRealm(null)}
        >
          <X aria-hidden />
        </button>
      </div>
      {realm ? (
        <Details session={session} realm={realm} />
      ) : (
        <p className={css.today}>It does not exist at this point in history.</p>
      )}
    </aside>
  );
}

function Details({ session, realm }: { session: Session; realm: Realm }) {
  const { ruler, heir, line, seat, capital, ideas } = realm;
  const [x, y] = capital;
  const relations = realm.relations.toSorted(
    (a, b) => b.stance - a.stance || Math.abs(b.trust) - Math.abs(a.trust),
  );
  return (
    <>
      <p className={css.today}>
        {realm.people.toLocaleString()} people in{' '}
        {realm.towns === 1 ? 'one town' : `${realm.towns} towns`}. Since{' '}
        {dayText(realm.founded).toLowerCase()}.
      </p>
      <div className={css.scroll}>
        <Section title="Rulers">
          <ul className={css.rows}>
            {ruler && (
              <li>
                <PersonLink session={session} who={ruler} />
                <span>{line > 0 ? `Ruler, ${line + 1} in one family` : 'Ruler'}</span>
              </li>
            )}
            {heir && realm.form !== 0 && (
              <li>
                <PersonLink session={session} who={heir} />
                <span>Heir</span>
              </li>
            )}
          </ul>
          <button
            type="button"
            className={css.meet}
            onClick={() => session.visitPlace({ x: Math.floor(x), y: Math.floor(y) })}
          >
            <Castle aria-hidden />
            Visit {seat ?? 'the capital'}
          </button>
          {ruler && (
            <button type="button" className={css.meet} onClick={() => session.openFamily(ruler.id)}>
              <Network aria-hidden />
              Family of {ruler.name}
            </button>
          )}
        </Section>
        {realm.decided !== null && (
          <Section title="Why" aside={dayText(realm.decided).toLowerCase()}>
            <p className={css.choice}>
              <span>{policyText(realm)}</span>
              <Score weights={realm.weights} />
            </p>
            {realm.policy > 0 && <Weights reasons={motives(realm)} />}
            {realm.policy === 0 && (
              <p className={css.note}>No other course seemed better to the ruler.</p>
            )}
          </Section>
        )}
        {relations.length > 0 && (
          <Section title="Neighbours">
            <ul className={css.rows}>
              {relations.slice(0, 8).map(({ id, name, stance, trust, attacking }) => (
                <li key={id}>
                  <button
                    type="button"
                    className={css.link}
                    onClick={() => session.selectRealm(id)}
                  >
                    {name}
                  </button>
                  <span className={stance === 2 ? css.war : undefined}>
                    {stance === 2
                      ? attacking
                        ? 'Attacking them'
                        : 'Under attack'
                      : `${STANCES[stance]}, ${trustText(trust)}`}
                  </span>
                </li>
              ))}
            </ul>
          </Section>
        )}
        <Section title="Banner">
          <p className={css.note}>{bannerText(realm)}</p>
        </Section>
        <Section title="Known in the capital">
          <p className={css.note}>
            {ideas.length ? ideasText(ideas) : 'Nothing beyond farming yet'}.
          </p>
        </Section>
      </div>
    </>
  );
}
