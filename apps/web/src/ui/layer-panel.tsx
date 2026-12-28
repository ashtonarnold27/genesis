import { BIOMES } from '@genesis/protocol';
import { BIOME_COLOURS, LAYERS, type Layer, type LayerId, type Rgb } from '@genesis/renderer';
import {
  ArrowLeftRight,
  CloudRain,
  Crown,
  Layers,
  type LucideIcon,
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
};

const toCss = (colour: Rgb) => `rgb(${colour.map(Math.round).join(' ')})`;

export function LayerPanel({ session }: { session: Session }) {
  const active = useStore((s) => s.layer);
  const clouds = useStore((s) => s.clouds);
  const layer = LAYERS.find((item) => item.id === active);
  return (
    <section className={`${css.panel} ${css.left}`} aria-label="Map layers">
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
      {active === 'terrain' && (
        <button
          type="button"
          role="switch"
          aria-checked={clouds}
          className={css.toggle}
          onClick={() => session.setClouds(!clouds)}
        >
          Clouds
          <i />
        </button>
      )}
    </section>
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
