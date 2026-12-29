import { CELL_KM } from '@genesis/protocol';
import { Maximize, Minus, Plus } from 'lucide-react';
import type { Session } from '../state/session';
import { useStore } from '../state/store';
import css from './app.module.css';

const ROUND = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000];

export function MapCorner({ session }: { session: Session }) {
  const scale = useStore((s) => s.scale);
  const pixelsPerKm = scale / CELL_KM;
  // The longest round distance that fits in 120 pixels.
  const km = ROUND.findLast((distance) => distance * pixelsPerKm <= 120) ?? 1;
  return (
    <section className={css.corner} aria-label="Scale and zoom">
      <div className={css.scale} style={{ width: km * pixelsPerKm }}>
        {km.toLocaleString()} km
        <i />
      </div>
      <div className={`${css.panel} ${css.zoom}`}>
        <button
          type="button"
          className={css.button}
          aria-label="Zoom in"
          onClick={() => session.zoom(1.7)}
        >
          <Plus aria-hidden />
        </button>
        <button
          type="button"
          className={css.button}
          aria-label="Zoom out"
          onClick={() => session.zoom(1 / 1.7)}
        >
          <Minus aria-hidden />
        </button>
        <button
          type="button"
          className={css.button}
          aria-label="Show the whole map"
          onClick={() => session.fit()}
        >
          <Maximize aria-hidden />
        </button>
      </div>
    </section>
  );
}
