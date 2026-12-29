import { BIOMES } from '@genesis/protocol';
import { BIOME_COLOURS, LAYERS, type Layer, type LayerId, type Rgb } from '@genesis/renderer';
import {
  ArrowLeftRight,
  Cloud,
  CloudRain,
  Crown,
  Languages,
  Layers,
  type LucideIcon,
  Moon,
  Mountain,
  Puzzle,
  Thermometer,
  Tractor,
  TreePine,
  Users,
  Wheat,
} from 'lucide-react';
import type { Session } from '../state/session';
import { useStore } from '../state/store';
import css from './app.module.css';
import { LanguageLegend } from './languages';

const ICONS: Record<LayerId, LucideIcon> = {
  terrain: Layers,
  elevation: Mountain,
  temperature: Thermometer,
  rainfall: CloudRain,
  biomes: TreePine,
  plates: Puzzle,
  food: Wheat,
  fields: Tractor,
  people: Users,
  trade: ArrowLeftRight,
  realms: Crown,
  tongues: Languages,
};

const toCss = (colour: Rgb) => `rgb(${colour.map(Math.round).join(' ')})`;

export function LayerPanel({ session }: { session: Session }) {
  const active = useStore((s) => s.layer);
  const clouds = useStore((s) => s.clouds);
  const night = useStore((s) => s.night);
  const layer = LAYERS.find((item) => item.id === active);
  return (
    <section data-covers="left" className={`${css.panel} ${css.left}`} aria-label="Map layers">
      <h2 className={css.panelTitle}>Layers</h2>
      <div role="radiogroup" aria-label="Map layer">
        {LAYERS.map(({ id, name }) => {
          const Icon = ICONS[id];
          return (
            // biome-ignore lint/a11y/useSemanticElements: styled as a list of buttons
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={id === active}
              aria-label={name}
              title={name}
              className={css.layer}
              onClick={() => session.setLayer(id)}
            >
              <Icon aria-hidden />
              <span>{name}</span>
            </button>
          );
        })}
      </div>
      {layer?.ramp && <RampLegend layer={layer} />}
      {active === 'biomes' && <BiomeLegend />}
      {active === 'tongues' && <LanguageLegend />}
      {active === 'terrain' && (
        <>
          <Toggle icon={Moon} name="Night" on={night} change={(on) => session.setNight(on)} />
          <Toggle icon={Cloud} name="Clouds" on={clouds} change={(on) => session.setClouds(on)} />
        </>
      )}
    </section>
  );
}

interface ToggleProps {
  icon: LucideIcon;
  name: string;
  on: boolean;
  change: (on: boolean) => void;
}

function Toggle({ icon: Icon, name, on, change }: ToggleProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={name}
      title={name}
      className={css.toggle}
      onClick={() => change(!on)}
    >
      <Icon aria-hidden />
      <span>{name}</span>
      <i />
    </button>
  );
}

function RampLegend({ layer }: { layer: Layer }) {
  const stops = layer.ramp ?? [];
  const first = stops[0];
  const last = stops.at(-1);
  if (!first || !last) return null;
  const range = last.value - first.value;
  const gradient = stops
    .map((s) => `${toCss(s.colour)} ${((s.value - first.value) / range) * 100}%`)
    .join(', ');
  return (
    <div className={css.legend}>
      <div
        className={css.rampBar}
        style={{ background: `linear-gradient(to right, ${gradient})` }}
      />
      <div className={css.rampLabels}>
        <span>{first.value.toLocaleString().replace('-', '−')}</span>
        <span>
          {last.value.toLocaleString()} {layer.unit}
        </span>
      </div>
    </div>
  );
}

function BiomeLegend() {
  const world = useStore((s) => s.world);
  const present = new Set(world?.biome);
  return (
    <ul className={`${css.legend} ${css.swatches}`}>
      {BIOMES.map((name, index) =>
        index > 0 && present.has(index) ? (
          <li key={name}>
            <i style={{ background: toCss(BIOME_COLOURS[index] ?? [0, 0, 0]) }} />
            {name}
          </li>
        ) : null,
      )}
    </ul>
  );
}
