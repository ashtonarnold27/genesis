import { STAGES, type Stage } from '@genesis/protocol';
import { LAYERS } from '@genesis/renderer';
import { useEffect, useRef } from 'react';
import type { Session } from '../state/session';
import { useStore } from '../state/store';
import { AnalyticsDialog } from './analytics';
import css from './app.module.css';
import { ChronicleDialog, HelpDialog, NewWorldDialog, SavesDialog } from './dialogs';
import { ExperimentsDialog } from './experiments';
import { FamilyDialog, KinBanner } from './family';
import { Inspector } from './inspector';
import { LanguagesDialog } from './languages';
import { LayerPanel } from './layer-panel';
import { MapCorner } from './map-corner';
import { PersonPanel } from './person';
import { PopulationPanel } from './population';
import { RealmPanel } from './realm';
import { TimeBar } from './time-bar';
import { TimelinePanel } from './timeline';
import { ToolsPanel } from './tools';
import { TopBar } from './top-bar';
import { Tour } from './tour';

const STAGE_TEXT: Record<Stage, string> = {
  plates: 'Setting plates adrift',
  erosion: 'Raising mountains and wearing them down',
  climate: 'Following the wind and rain',
  valleys: 'Carving valleys',
  rivers: 'Filling lakes and rivers',
  biomes: 'Spreading forests, grass and sand',
};

export function App({ session }: { session: Session }) {
  const host = useRef<HTMLDivElement>(null);
  const hasWorld = useStore((s) => s.world !== null);
  const building = useStore((s) => s.building !== null);
  const failure = useStore((s) => s.failure);
  const dialog = useStore((s) => s.dialog);
  const toolsOpen = useStore((s) => s.toolsOpen);
  const notice = useStore((s) => s.notice);
  const filming = useStore((s) => s.filming !== null);

  useEffect(() => (host.current ? session.attach(host.current) : undefined), [session]);
  useShortcuts(session);

  return (
    <div className={css.app}>
      {/* The map takes keyboard focus so that arrow keys can move it. */}
      <div
        ref={host}
        className={`${css.map} ${building || failure ? css.dimmed : ''}`}
        role="application"
        aria-label="World map. Arrow keys move, plus and minus zoom, Enter inspects the centre."
        // biome-ignore lint/a11y/noNoninteractiveTabindex: the map is interactive
        tabIndex={0}
      />
      {hasWorld && !building && !failure && (
        <div className={css.interface} data-tools={toolsOpen || undefined} inert={filming}>
          <TopBar session={session} />
          <LayerPanel session={session} />
          <Inspector session={session} />
          <PersonPanel session={session} />
          <RealmPanel session={session} />
          <PopulationPanel session={session} />
          <div className={css.bottom}>
            <TimeBar session={session} />
            <MapCorner session={session} />
          </div>
          <KinBanner session={session} />
          <ToolsPanel session={session} />
          <TimelinePanel session={session} />
        </div>
      )}
      {hasWorld && !building && !failure && <Tour session={session} />}
      {filming && <Filming session={session} />}
      {building && !failure && <Building />}
      {failure && (
        <div className={css.building} role="alert">
          <div className={css.failure}>
            <h2>Something went wrong</h2>
            <p>{failure}</p>
            <button
              type="button"
              className={`${css.button} ${css.primary}`}
              onClick={() => location.reload()}
            >
              Reload
            </button>
          </div>
        </div>
      )}
      {dialog === 'new' && <NewWorldDialog session={session} />}
      {dialog === 'saves' && <SavesDialog session={session} />}
      {dialog === 'chronicle' && <ChronicleDialog session={session} />}
      {dialog === 'analytics' && <AnalyticsDialog session={session} />}
      {dialog === 'experiments' && <ExperimentsDialog session={session} />}
      {dialog === 'languages' && <LanguagesDialog session={session} />}
      {dialog === 'family' && <FamilyDialog session={session} />}
      {dialog === 'help' && <HelpDialog session={session} />}
      <div role="status">
        {notice && (
          <div key={notice.id} className={`${css.panel} ${css.notice}`}>
            {notice.text}
          </div>
        )}
      </div>
    </div>
  );
}

/** Shown while a film is made. The map can still be moved, and the film follows. */
function Filming({ session }: { session: Session }) {
  const done = useStore((s) => s.filming) ?? 0;
  return (
    <section className={`${css.panel} ${css.filming}`} aria-label="Making a film">
      <p>
        <strong>Making a film</strong> <span>{Math.floor(done * 100)}%</span>
      </p>
      <div
        className={css.progress}
        role="progressbar"
        aria-label="Film"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.floor(done * 100)}
      >
        <i style={{ transform: `scaleX(${done})` }} />
      </div>
      <p className={css.note}>Move the map while it runs, and the film moves along.</p>
      <button type="button" className={css.button} onClick={() => session.stopFilm()}>
        Cancel
      </button>
    </section>
  );
}

function Building() {
  const building = useStore((s) => s.building);
  if (!building) return null;
  const { settings, stage, fraction } = building;
  return (
    <div className={css.building}>
      <h2>{settings.seed}</h2>
      <p>{STAGE_TEXT[stage]}</p>
      <div
        className={css.progress}
        role="progressbar"
        aria-label="Building the world"
        aria-valuemin={0}
        aria-valuemax={STAGES.length}
        aria-valuenow={STAGES.indexOf(stage)}
      >
        <i style={{ transform: `scaleX(${fraction})` }} />
      </div>
    </div>
  );
}

function useShortcuts(session: Session): void {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      const { playing, world, tool, filming } = useStore.getState();
      if (filming !== null) {
        if (event.key === 'Escape') session.stopFilm();
        return;
      }
      // The page itself knows first when a dialog has closed. The store only
      // hears of it a moment later, and a quick second Escape would be lost.
      const inDialog = document.querySelector('dialog[open]') !== null;
      if (inDialog || !world || target.closest('input:not([type="range"]), textarea')) return;
      if ((event.ctrlKey || event.metaKey) && event.key === 'z' && !event.shiftKey) {
        event.preventDefault();
        session.undo();
      }
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      const layer = LAYERS[Number(event.key) - 1];
      if (event.key === ' ' && !target.closest('button')) session.setPlaying(!playing);
      else if (event.key === 'Escape' && tool) session.pickTool(null);
      else if (event.key === 'g') session.toggleTools();
      else if (event.key === 'Escape' && useStore.getState().kinShown) session.showKin(false);
      else if (event.key === 'Escape') void session.select(null);
      else if (event.key === 'm') session.meetSomeone();
      else if (event.key === 't') session.toggleTimeline();
      else if (event.key === '[') session.stepYears(-1);
      else if (event.key === ']') session.stepYears(1);
      else if (event.key === 'l') session.setNight(!useStore.getState().night);
      else if (event.key === 'n') useStore.setState({ dialog: 'new' });
      else if (event.key === 'x') useStore.setState({ dialog: 'experiments' });
      else if (event.key === '?') useStore.setState({ dialog: 'help' });
      else if (layer) session.setLayer(layer.id);
      else return;
      event.preventDefault();
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [session]);
}
