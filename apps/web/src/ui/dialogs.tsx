import { type Annal, dateFromTick, type WorldSettings } from '@genesis/protocol';
import { BookOpen, Dices, Download, FolderOpen, Landmark, Signpost, Trash2, X } from 'lucide-react';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import type { Save } from '../saves/store';
import { MAX_SEED_LENGTH, RANGES, randomSeed, SHAPES, type Tunable } from '../state/link';
import type { Session } from '../state/session';
import { notify, useStore } from '../state/store';
import { startTour } from '../state/tour';
import css from './app.module.css';
import { percent, Slider, signedDegrees } from './slider';
import { annalText } from './words';

export const close = () => useStore.setState({ dialog: null });

export function Dialog({
  title,
  children,
  wide = false,
}: {
  title: string;
  children: ReactNode;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);
  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: Escape already closes a native dialog
    <dialog
      ref={ref}
      className={`${css.dialog} ${wide ? css.wide : ''}`}
      aria-label={title}
      onClose={close}
      onClick={(event) => {
        // Only the backdrop reports the dialog itself as the target.
        if (event.target !== event.currentTarget) return;
        const box = event.currentTarget.getBoundingClientRect();
        const { clientX: x, clientY: y } = event;
        if (x < box.left || x > box.right || y < box.top || y > box.bottom) close();
      }}
    >
      <div className={css.dialogHead}>
        <h2>{title}</h2>
        <button type="button" className={css.button} aria-label="Close" onClick={close}>
          <X aria-hidden />
        </button>
      </div>
      {children}
    </dialog>
  );
}

export const TUNING: { key: Tunable; label: string; text: (value: number) => string }[] = [
  { key: 'land', label: 'Land', text: percent },
  { key: 'islands', label: 'Islands', text: percent },
  { key: 'plates', label: 'Tectonic plates', text: String },
  { key: 'mountains', label: 'Mountain building', text: percent },
  { key: 'warmth', label: 'Temperature', text: signedDegrees },
  { key: 'rainfall', label: 'Rainfall', text: percent },
];

export function NewWorldDialog({ session }: { session: Session }) {
  const current = useStore((s) => s.world?.settings);
  const [settings, setSettings] = useState<WorldSettings | null>(
    current ? { ...current, seed: randomSeed() } : null,
  );
  if (!settings) return null;
  const seed = settings.seed.trim();
  return (
    <Dialog title="New world">
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (seed) session.open({ ...settings, seed });
        }}
      >
        <label className={css.seedField}>
          Seed
          <div className={css.seedRow}>
            <input
              value={settings.seed}
              maxLength={MAX_SEED_LENGTH}
              autoComplete="off"
              spellCheck={false}
              onChange={(event) => setSettings({ ...settings, seed: event.target.value })}
            />
            <button
              type="button"
              className={css.button}
              aria-label="Random seed"
              title="Random seed"
              onClick={() => setSettings({ ...settings, seed: randomSeed() })}
            >
              <Dices aria-hidden />
            </button>
          </div>
        </label>
        <fieldset className={css.chapters} aria-label="Shape of the land">
          {Object.entries(SHAPES).map(([name, shape]) => (
            <button
              key={name}
              type="button"
              className={css.button}
              aria-pressed={settings.islands === shape.islands && settings.land === shape.land}
              onClick={() => setSettings({ ...settings, ...shape })}
            >
              {name}
            </button>
          ))}
        </fieldset>
        {TUNING.map(({ key, label, text }) => (
          <Slider
            key={key}
            label={label}
            value={settings[key]}
            text={text(settings[key])}
            {...RANGES[key]}
            onChange={(value) => setSettings({ ...settings, [key]: value })}
          />
        ))}
        <div className={css.dialogActions}>
          <button type="button" className={css.button} onClick={close}>
            Cancel
          </button>
          <button type="submit" className={`${css.button} ${css.primary}`} disabled={!seed}>
            Create world
          </button>
        </div>
      </form>
    </Dialog>
  );
}

/** Kinds of news to look through, by their number in `NEWS`. */
const CHAPTERS = {
  Everything: null,
  Realms: [1, 3, 7, 8, 9],
  Wars: [4, 5, 6],
  Ideas: [10, 11],
  Sea: [12],
};

/** The history of this timeline, latest first. Each line leads to its day. */
export function ChronicleDialog({ session }: { session: Session }) {
  const annals = useStore((s) => s.annals);
  const branch = useStore((s) => s.frame?.branch ?? 0);
  const [chapter, setChapter] = useState<keyof typeof CHAPTERS>('Everything');
  const wanted: number[] | null = CHAPTERS[chapter];
  const lines = annals.filter(({ news }) => !wanted || wanted.includes(news)).toReversed();
  const yearOf = (annal: Annal | undefined) => annal && dateFromTick(Math.max(0, annal.day)).year;
  return (
    <Dialog title="Chronicle">
      <p className={css.hint}>
        {annals.length > 0
          ? 'Choose a line to travel to that day.'
          : 'Nothing worth telling has happened yet. Realms form once settlements grow.'}
      </p>
      <button type="button" className={css.meet} onClick={() => void session.studio.book()}>
        <BookOpen aria-hidden />
        Turn it into a book
      </button>
      <fieldset className={css.chapters} aria-label="Show">
        {Object.keys(CHAPTERS).map((name) => (
          <button
            key={name}
            type="button"
            className={css.button}
            aria-pressed={name === chapter}
            onClick={() => setChapter(name as keyof typeof CHAPTERS)}
          >
            {name}
          </button>
        ))}
      </fieldset>
      <ol className={css.chronicle}>
        {lines.map((annal, i) => (
          <li key={[annal.day, annal.news, annal.who, annal.whom, annal.spot].join()}>
            <button
              type="button"
              onClick={() => {
                close();
                session.goTo({ branch, tick: Math.max(0, annal.day) });
                session.setPlaying(false);
                session.look(annal.spot);
              }}
            >
              <span>{yearOf(annal) === yearOf(lines[i - 1]) ? '' : yearOf(annal)}</span>
              {annalText(annal)}
            </button>
          </li>
        ))}
      </ol>
    </Dialog>
  );
}

export function SavesDialog({ session }: { session: Session }) {
  const [saves, setSaves] = useState<Save[] | null>(null);
  const showcase = useStore((s) => s.showcase);
  const picker = useRef<HTMLInputElement>(null);
  useEffect(() => {
    session.saves.list().then(setSaves, () => {
      setSaves([]);
      notify('Saved worlds could not be read. This browser may be blocking storage.');
    });
  }, [session]);

  const remove = async (id: string) => {
    await session.saves.remove(id);
    setSaves(await session.saves.list());
  };
  return (
    <Dialog title="Saved worlds">
      {saves?.length === 0 && (
        <p className={css.hint}>Nothing saved yet. Choose Save to keep the world you are in.</p>
      )}
      {showcase && (
        <button type="button" className={css.meet} onClick={() => void session.openShowcase()}>
          <Landmark aria-hidden />
          Visit a world that is 270 years old
        </button>
      )}
      <input
        ref={picker}
        type="file"
        aria-label="World file"
        hidden
        onChange={({ target }) => {
          const [file] = target.files ?? [];
          if (file) void session.openFile(file);
          target.value = '';
        }}
      />
      <button type="button" className={css.meet} onClick={() => picker.current?.click()}>
        <FolderOpen aria-hidden />
        Open a world file
      </button>
      <ul className={css.saves}>
        {saves?.map((save) => (
          <li key={save.id}>
            <button
              type="button"
              className={css.save}
              onClick={() => session.open(save.settings, save)}
            >
              <Thumbnail picture={save.thumbnail} />
              <span>
                <strong>{save.settings.seed}</strong>
                <small>
                  Year {dateFromTick(save.tick).year}
                  {save.timeline &&
                    save.timeline.branches.length > 1 &&
                    `, ${save.timeline.branches.length} timelines`}
                </small>
                <small>
                  Saved{' '}
                  {new Date(save.savedAt).toLocaleString(undefined, {
                    dateStyle: 'medium',
                    timeStyle: 'short',
                  })}
                </small>
              </span>
            </button>
            <button
              type="button"
              className={css.button}
              aria-label={`Download ${save.settings.seed}`}
              title="Download as a file, to keep or to share"
              onClick={() => void session.downloadWorld(save)}
            >
              <Download aria-hidden />
            </button>
            <button
              type="button"
              className={css.button}
              aria-label={`Delete ${save.settings.seed}`}
              onClick={() => void remove(save.id)}
            >
              <Trash2 aria-hidden />
            </button>
          </li>
        ))}
      </ul>
    </Dialog>
  );
}

function Thumbnail({ picture }: { picture: Save['thumbnail'] }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!picture) return;
    const next = URL.createObjectURL(new Blob([picture]));
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [picture]);
  return url ? <img src={url} alt="" /> : <i />;
}

const KEYS: [string, string][] = [
  ['Move', 'Drag, arrow keys or W A S D'],
  ['Zoom', 'Scroll, pinch, + and −'],
  ['Show the whole map', '0'],
  ['Inspect a place', 'Click, or Enter for the centre'],
  ['Pause or play', 'Space'],
  ['Go back or forward a year', '[ and ]'],
  ['Show or hide the timeline', 'T'],
  ['Shape the world', 'G, then click or paint. Escape puts the tool away'],
  ['Undo what you did today', 'Ctrl or ⌘ Z'],
  ['Switch to one of the first nine layers', '1 to 9'],
  ['Meet someone', 'M'],
  ['Night and day', 'L'],
  ['Experiments', 'X'],
  ['New world', 'N'],
];

export function HelpDialog({ session }: { session: Session }) {
  return (
    <Dialog title="Controls">
      <button type="button" className={css.meet} onClick={() => void startTour(session)}>
        <Signpost aria-hidden />
        Take the guided tour
      </button>
      <dl className={css.keys}>
        {KEYS.map(([what, how]) => (
          <div key={what}>
            <dt>{what}</dt>
            <dd>{how}</dd>
          </div>
        ))}
      </dl>
    </Dialog>
  );
}
