import type { Family, Relative } from '@genesis/protocol';
import { Crown, Network, Sparkles, UserSearch, X } from 'lucide-react';
import type { Session } from '../state/session';
import { useStore } from '../state/store';
import shared from './app.module.css';
import { Dialog } from './dialogs';
import css from './family.module.css';
import { kinText, ledText, lifespan, lifeYears } from './words';

/** More children than this would not fit. */
const MOST_CHILDREN = 24;

/** Somebody's ancestors above them and their children below, back to the first people. */
export function FamilyDialog({ session }: { session: Session }) {
  const tree = useStore((s) => s.family?.tree);
  return (
    <Dialog title="Family tree" wide>
      {tree ? (
        <Tree tree={tree} session={session} />
      ) : (
        <p className={shared.hint}>
          {tree === null ? 'They have not been born yet on this day.' : 'Looking through the ages.'}
        </p>
      )}
    </Dialog>
  );
}

const GENERATIONS: Record<number, string> = {
  8: 'Great-grandparents',
  4: 'Grandparents',
  2: 'Parents',
};

function Tree({ tree, session }: { tree: Family; session: Session }) {
  const { who, ancestors, partners, children, foremother, alive } = tree;
  const go = (relative: Relative) => session.openFamily(relative.id);
  // The furthest come first. Generations of whom nobody is known are left out.
  const generations = [ancestors.slice(6, 14), ancestors.slice(2, 6), ancestors.slice(0, 2)].filter(
    (generation) => generation.some((one) => one !== null),
  );
  return (
    <div className={css.tree}>
      {generations.map((generation) => (
        <ul
          key={generation.length}
          className={css.generation}
          data-size={generation.length}
          aria-label={GENERATIONS[generation.length]}
        >
          {generation.map((one, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: the place says who they are
            <li key={i} data-unknown={one === null || undefined}>
              {one && <Card relative={one} onPick={go} />}
            </li>
          ))}
        </ul>
      ))}
      <section className={css.centre} aria-label={who.name}>
        <h3>
          {who.led && <Crown aria-hidden />}
          {who.name}
        </h3>
        <p>
          {lifespan(who)}.{who.led && ` ${ledText(who.led)}.`}
        </p>
        <p>
          {who.descendants === 0
            ? 'Nobody descends from them.'
            : `${who.descendants.toLocaleString()} descended from them. ${kinText(who.living, alive)}`}
        </p>
        <div className={css.actions}>
          {who.died === null && (
            <button
              type="button"
              className={shared.button}
              onClick={() => {
                useStore.setState({ dialog: null });
                session.selectPerson(who.id, true);
              }}
            >
              <UserSearch aria-hidden />
              Go to them
            </button>
          )}
          {who.living > 0 && (
            <button type="button" className={shared.button} onClick={() => session.showKin(true)}>
              <Sparkles aria-hidden />
              Show descendants on the map
            </button>
          )}
          {foremother.id !== who.id && (
            <button type="button" className={shared.button} onClick={() => go(foremother)}>
              <Network aria-hidden />
              First mother of the line
            </button>
          )}
        </div>
        {partners.length > 0 && (
          <p className={css.partners}>
            {children.length === 1 ? 'One child' : `${children.length} children`} with{' '}
            {partners.map((partner, i) => (
              <span key={partner.id}>
                {i > 0 && (i === partners.length - 1 ? ' and ' : ', ')}
                <button type="button" className={shared.link} onClick={() => go(partner)}>
                  {partner.name}
                </button>
              </span>
            ))}
          </p>
        )}
      </section>
      {children.length > 0 && (
        <ul className={`${css.generation} ${css.children}`} aria-label="Children">
          {children.slice(0, MOST_CHILDREN).map((child) => (
            <li key={child.id}>
              <Card relative={child} onPick={go} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Card({ relative, onPick }: { relative: Relative; onPick: (relative: Relative) => void }) {
  const { name, died, led, living } = relative;
  return (
    <button
      type="button"
      className={css.card}
      data-alive={died === null || undefined}
      title={`${lifespan(relative)}.${led ? ` ${ledText(led)}.` : ''}`}
      onClick={() => onPick(relative)}
    >
      <strong>
        {led && <Crown aria-label={ledText(led)} />}
        {name}
      </strong>
      <small>{lifeYears(relative)}</small>
      {living > 0 && <small>{living.toLocaleString()} living</small>}
    </button>
  );
}

/** Says whose family stands out on the map. */
export function KinBanner({ session }: { session: Session }) {
  const shown = useStore((s) => s.kinShown);
  const tree = useStore((s) => s.family?.tree ?? null);
  if (!shown || !tree) return null;
  const { who, alive } = tree;
  return (
    <section className={`${shared.panel} ${css.banner}`} aria-label="Family on the map">
      <p>
        <strong>Descendants of {who.name}.</strong> {kinText(who.living, alive)}
      </p>
      <button type="button" className={shared.button} onClick={() => session.openFamily(who.id)}>
        <Network aria-hidden />
        Tree
      </button>
      <button
        type="button"
        className={shared.button}
        aria-label="Show everybody alike"
        onClick={() => session.showKin(false)}
      >
        <X aria-hidden />
      </button>
    </section>
  );
}
