import { BIOMES, CELL_KM, type Frame, type WorldData } from '@genesis/protocol';
import { X } from 'lucide-react';
import type { Session } from '../state/session';
import { type Selection, useStore } from '../state/store';
import css from './app.module.css';

/** Rivers smaller than this are streams, and are not drawn on the map. */
const RIVER_DISCHARGE = 9;

const whole = (value: number) => Math.round(value).toLocaleString();
const degrees = (value: number) => `${Math.round(value).toLocaleString().replace('-', '−')} °C`;

export function Inspector({ session }: { session: Session }) {
  const selection = useStore((s) => s.selection);
  const world = useStore((s) => s.world);
  const frame = useStore((s) => s.frame);
  if (!selection || !world || !frame) return null;

  const { title, today, facts } = describe(world, frame, selection);
  return (
    <aside className={`${css.panel} ${css.right} ${css.place}`} aria-label="Selected place">
      <div className={css.placeHead}>
        <h2>{title}</h2>
        <button
          type="button"
          className={css.button}
          aria-label="Close"
          onClick={() => void session.select(null)}
        >
          <X aria-hidden />
        </button>
      </div>
      <p className={css.today}>{today}</p>
      <dl className={css.facts}>
        {facts.map(([name, value]) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </aside>
  );
}

function describe(world: WorldData, frame: Frame, place: Selection) {
  const cell = place.y * world.width + place.x;
  const biome = world.biome[cell] ?? 0;
  const elevation = world.elevation[cell] ?? 0;
  const temperature = world.temperature[cell] ?? 0;
  const discharge = world.discharge[cell] ?? 0;

  const region =
    Math.floor((place.y * frame.regionsHigh) / world.height) * frame.regionsWide +
    Math.floor((place.x * frame.regionsWide) / world.width);
  const weather = (channel: number) => (frame.weather[region * 4 + channel] ?? 0) / 255;
  const now = temperature + (weather(3) - 0.5) * 80;
  const isWater = biome < 2;

  let ground = '';
  if (!isWater) {
    if (weather(0) > 0.35 && now < 4) ground = ', snow on the ground';
    else if (weather(2) < 0.1) ground = ', parched soil';
    else if (weather(1) > 0.6) ground = ', in full leaf';
  }

  const facts: [string, string][] = [];
  if (biome === 0) {
    facts.push(['Depth', `${whole(-elevation)} m`]);
  } else {
    facts.push(['Elevation', `${whole(elevation)} m`]);
  }
  facts.push(['Yearly average', degrees(temperature)]);
  if (biome !== 0) {
    facts.push(['Rainfall', `${whole(world.rainfall[cell] ?? 0)} mm a year`]);
    if (discharge >= RIVER_DISCHARGE) facts.push(['River flow', `${whole(discharge)} m³/s`]);
    if (place.route) facts.push(['Downstream to the sea', `${whole(routeKm(place.route))} km`]);
  }

  const name = BIOMES[biome] ?? 'Unknown';
  return {
    title: discharge >= 150 && biome > 1 ? `River in ${name.toLowerCase()}` : name,
    today: `${degrees(now)} today${ground}`,
    facts,
  };
}

function routeKm(route: Float32Array): number {
  let cells = 0;
  for (let i = 2; i < route.length; i += 2) {
    const [ax = 0, ay = 0, bx = 0, by = 0] = route.subarray(i - 2, i + 2);
    cells += Math.hypot(bx - ax, by - ay);
  }
  return cells * CELL_KM;
}
