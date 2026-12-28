import type { CSSProperties } from 'react';
import css from './app.module.css';

interface Props {
  label: string;
  value: number;
  text: string;
  min: number;
  max: number;
  step: number;
  onChange(value: number): void;
}

export function Slider({ label, value, text, min, max, step, onChange }: Props) {
  const at = { '--at': (value - min) / (max - min) } as CSSProperties;
  return (
    <label className={css.slider}>
      <span>
        {label}
        <output>{text}</output>
      </span>
      <input
        type="range"
        // The label would name the <output>, which comes first inside it.
        aria-label={label}
        style={at}
        min={min}
        max={max}
        step={step}
        value={value}
        aria-valuetext={text}
        onChange={(event) => onChange(event.target.valueAsNumber)}
      />
    </label>
  );
}

export const signedDegrees = (value: number) =>
  value === 0 ? 'Unchanged' : `${value > 0 ? '+' : '−'}${Math.abs(value)} °C`;

export const percent = (value: number) => `${Math.round(value * 100)}%`;
