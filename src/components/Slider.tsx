import type { CSSProperties, InputHTMLAttributes } from 'react';

/** A range input whose track is filled up to the thumb. */
export function Slider(props: Omit<InputHTMLAttributes<HTMLInputElement>, 'type'>) {
  const min = Number(props.min ?? 0);
  const max = Number(props.max ?? 100);
  const fill = max > min ? ((Number(props.value) - min) / (max - min)) * 100 : 0;
  return <input {...props} type="range" style={{ ...props.style, '--fill': `${Math.max(0, Math.min(100, fill))}%` } as CSSProperties} />;
}
