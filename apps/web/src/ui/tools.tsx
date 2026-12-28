import { CELL_KM, type Deed } from '@genesis/protocol';
import {
  Activity,
  Biohazard,
  CloudOff,
  CloudRainWind,
  Droplets,
  Flame,
  type LucideIcon,
  Mountain,
  MountainSnow,
  Orbit,
  Shovel,
  Snowflake,
  Sprout,
  Sun,
  Undo2,
  UserPlus,
  Waves,
  X,
} from 'lucide-react';
import type { Session } from '../state/session';
import { useStore } from '../state/store';
import { isPast } from '../state/timeline';
import { isBrush, TOOLS, toolFor } from '../state/tools';
import shared from './app.module.css';
import { percent, Slider } from './slider';
import css from './tools.module.css';

const ICONS: Record<Deed, LucideIcon> = {
  raise: Mountain,
  lower: Shovel,
  smooth: Waves,
  moisten: Droplets,
  parch: Sun,
  rains: CloudRainWind,
  drought: CloudOff,
  frost: Snowflake,
  fire: Flame,
  plague: Biohazard,
  quake: Activity,
  eruption: MountainSnow,
  meteor: Orbit,
  bounty: Sprout,
  arrival: UserPlus,
};

/** Everything a person can do to the world by hand. */
export function ToolsPanel({ session }: { session: Session }) {
  const open = useStore((s) => s.toolsOpen);
  const active = useStore((s) => s.tool);
  const canUndo = useStore((s) => s.frame?.undo ?? false);
  if (!open) return null;
  return (
    <section className={`${shared.panel} ${css.tools}`} aria-label="Shape the world">
      <div className={css.groups} role="toolbar" aria-label="Tools">
        {TOOLS.map(({ group, tools }) => (
          // biome-ignore lint/a11y/useSemanticElements: a fieldset cannot be laid out in a row
          <div key={group} className={css.group} role="group" aria-label={group}>
            <h3>{group}</h3>
            <div>
              {tools.map(({ deed, name }) => {
                const Icon = ICONS[deed];
                return (
                  <button
                    key={deed}
                    type="button"
                    className={css.tool}
                    aria-pressed={deed === active}
                    data-harm={group === 'Disasters' || undefined}
                    onClick={() => session.pickTool(deed === active ? null : deed)}
                  >
                    <Icon aria-hidden />
                    <span>{name}</span>
                  </button>
                );
              })}
            </div>
          </div>
        ))}
        <div className={css.side}>
          <button
            type="button"
            className={shared.button}
            aria-label="Close tools"
            title="Close"
            onClick={() => session.toggleTools()}
          >
            <X aria-hidden />
          </button>
          <button
            type="button"
            className={shared.button}
            aria-label="Undo"
            title="Undo what was done today"
            disabled={!canUndo}
            onClick={() => session.undo()}
          >
            <Undo2 aria-hidden />
          </button>
        </div>
      </div>
      {active && <Settings session={session} deed={active} />}
    </section>
  );
}

function Settings({ session, deed }: { session: Session; deed: Deed }) {
  const radius = useStore((s) => s.toolRadius);
  const strength = useStore((s) => s.toolStrength);
  const past = useStore(isPast);
  const tool = toolFor(deed);
  if (!tool) return null;
  return (
    <div className={css.settings}>
      <p>
        {tool.hint} <span>{isBrush(deed) ? 'Hold and drag on the map.' : 'Click on the map.'}</span>
        {past && <strong> This is the past, so it starts a new timeline.</strong>}
      </p>
      <Slider
        label="Size"
        value={radius}
        text={`${(radius * 2 * CELL_KM).toLocaleString()} km`}
        min={tool.least}
        max={tool.most}
        step={1}
        onChange={(toolRadius) => session.setTool({ toolRadius })}
      />
      <Slider
        label="Strength"
        value={strength}
        text={percent(strength)}
        min={0.2}
        max={1}
        step={0.05}
        onChange={(toolStrength) => session.setTool({ toolStrength })}
      />
    </div>
  );
}
