import { Download, Printer } from 'lucide-react';
import { useRef } from 'react';
import type { Session } from '../state/session';
import { useStore } from '../state/store';
import shared from './app.module.css';
import css from './book.module.css';
import { Dialog } from './dialogs';

/** The book that was just written, ready to be read, printed or saved. */
export function BookDialog({ session }: { session: Session }) {
  const book = useStore((s) => s.book);
  const pages = useRef<HTMLIFrameElement>(null);
  if (!book) return null;
  return (
    <Dialog title="Book" wide>
      <div className={css.actions}>
        <button
          type="button"
          className={`${shared.button} ${shared.primary}`}
          onClick={() => session.studio.downloadBook()}
        >
          <Download aria-hidden />
          Save as a file
        </button>
        <button
          type="button"
          className={shared.button}
          onClick={() => pages.current?.contentWindow?.print()}
        >
          <Printer aria-hidden />
          Print
        </button>
      </div>
      {/* It holds no scripts, and the sandbox would not run any. */}
      <iframe
        ref={pages}
        className={css.pages}
        title="A history of this world"
        srcDoc={book.pages}
        sandbox="allow-same-origin allow-modals allow-popups allow-popups-to-escape-sandbox"
      />
    </Dialog>
  );
}
