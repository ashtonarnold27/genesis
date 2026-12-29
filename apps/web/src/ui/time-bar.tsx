import { dateFromTick, seasonName } from '@genesis/protocol';
import { History, Pause, Play, SunSnow, Wand } from 'lucide-react';
import { type CSSProperties, useState } from 'react';
import type { Session } from '../state/session';
import { SPEEDS, useStore } from '../state/store';
import { isPast } from '../state/timeline';
import css from './app.module.css';
import { percent, Slider, signedDegrees } from './slider';

const MONTHS = Array.from({ length: 12 }, (_, month) => month);

export function TimeBar({ session }: { session: Session }) {
  const tick = useStore((s) => s.frame?.tick ?? 0);
  const playing = useStore((s) => s.playing);
  const speed = useStore((s) => s.speed);
  const timelineOpen = useStore((s) => s.timelineOpen);
  const toolsOpen = useStore((s) => s.toolsOpen);
  const [climateOpen, setClimateOpen] = useState(false);
  const date = dateFromTick(tick);

  return (
    <section data-covers="bottom" className={`${css.panel} ${css.time}`} aria-label="Time">
      <button
        type="button"
        className={`${css.button} ${css.play}`}
        aria-label={playing ? 'Pause' : 'Play'}
        onClick={() => session.setPlaying(!playing)}
      >
        {playing ? <Pause aria-hidden /> : <Play aria-hidden />}
      </button>
      <div className={css.speeds} role="radiogroup" aria-label="Speed">
        {SPEEDS.map(({ label, name }, index) => (
          // biome-ignore lint/a11y/useSemanticElements: styled as a row of buttons
          <button
            key={label}
            type="button"
            role="radio"
            aria-checked={index === speed}
            aria-label={name}
            title={name}
            className={css.button}
            onClick={() => session.setSpeed(index)}
          >
            {label}
          </button>
        ))}
      </div>
      <button
        type="button"
        className={`${css.button} ${css.climateButton}`}
        aria-label="Climate"
        aria-expanded={climateOpen}
        onClick={() => setClimateOpen(!climateOpen)}
      >
        <SunSnow aria-hidden />
        <span>Climate</span>
      </button>
      <button
        type="button"
        className={`${css.button} ${css.climateButton}`}
        aria-label="Timeline"
        aria-expanded={timelineOpen}
        onClick={() => session.toggleTimeline()}
      >
        <History aria-hidden />
        <span>Timeline</span>
      </button>
      <button
        type="button"
        className={`${css.button} ${css.climateButton}`}
        aria-label="Shape the world"
        aria-expanded={toolsOpen}
        onClick={() => session.toggleTools()}
      >
        <Wand aria-hidden />
        <span>Shape</span>
      </button>
      <div className={css.year} aria-hidden>
        {MONTHS.map((month) => {
          const done = month < date.month ? 1 : month === date.month ? date.day / 30 : 0;
          return <i key={month} style={{ '--done': done } as CSSProperties} />;
        })}
      </div>
      <div className={css.date}>
        <strong>Year {date.year}</strong> <span>{seasonName(date.month)}</span>
      </div>
      {climateOpen && <ClimatePanel session={session} />}
    </section>
  );
}

function ClimatePanel({ session }: { session: Session }) {
  const warmth = useStore((s) => s.frame?.warmth ?? 0);
  const rainfall = useStore((s) => s.frame?.rainfall ?? 1);
  const past = useStore(isPast);
  return (
    <div className={`${css.panel} ${css.climate}`}>
      <h2>Change the climate</h2>
      <p className={css.hint}>
        {past
          ? 'This is the past. A change here starts a new timeline and keeps this one.'
          : 'Snow, soil and plants respond as the seasons pass.'}
      </p>
      <Slider
        label="Temperature"
        value={warmth}
        text={signedDegrees(warmth)}
        min={-10}
        max={10}
        step={0.5}
        onChange={(value) => session.setClimate(value, rainfall)}
      />
      <Slider
        label="Rainfall"
        value={rainfall}
        text={percent(rainfall)}
        min={0}
        max={2.5}
        step={0.05}
        onChange={(value) => session.setClimate(warmth, value)}
      />
    </div>
  );
}
