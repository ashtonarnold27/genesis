import { Copy } from 'lucide-react';
import type { ReactNode } from 'react';
import type { Session } from '../state/session';
import { useStore } from '../state/store';
import shared from './app.module.css';
import { Dialog } from './dialogs';
import css from './share.module.css';
import { dayText, waitText } from './words';

/** Links to the day being shown, and to the world at its beginning. */
export function ShareDialog({ session }: { session: Session }) {
  const links = useStore((s) => s.links);
  if (!links) return null;
  const { moment, world, tick, changes, wait } = links;
  return (
    <Dialog title="Share">
      {tick > 0 && (
        <Choice title="This day" link={moment} session={session}>
          {moment
            ? `Leads to ${dayText(tick).toLowerCase()}${changes > 0 ? ', with everything that was done to the world' : ''}. No history is in the link. The same world grows again, which takes ${waitText(wait)}.`
            : 'Too much was done to this world to fit into a link. Save it as a file from “Saved worlds” instead.'}
        </Choice>
      )}
      <Choice title="This world" link={world} session={session}>
        Opens the same land with its first people, and lets history begin.
      </Choice>
    </Dialog>
  );
}

function Choice({
  title,
  link,
  session,
  children,
}: {
  title: string;
  link: string | null;
  session: Session;
  children: ReactNode;
}) {
  return (
    <section className={css.choice} aria-label={title}>
      <h3>{title}</h3>
      <p>{children}</p>
      {link && (
        <div>
          <input
            readOnly
            value={link}
            aria-label={`Link to ${title.toLowerCase()}`}
            onFocus={(event) => event.target.select()}
          />
          <button
            type="button"
            className={`${shared.button} ${shared.primary}`}
            onClick={() => void session.copy(link)}
          >
            <Copy aria-hidden />
            Copy
          </button>
        </div>
      )}
    </section>
  );
}
