import { memo, useLayoutEffect, useRef } from 'react';
import './rolling.css';

// The DOM always contains the final formatted value. Only the decorative
// digit strip moves, so copying a price never picks up intermediate values.
export const RollingNumber = memo(function RollingNumber({ value }: { value: string }) {
  const root = useRef<HTMLSpanElement>(null);
  const previous = useRef('');
  useLayoutEffect(() => {
    const before = previous.current;
    previous.current = value;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    root.current?.querySelectorAll<HTMLElement>('.wheel').forEach((el, i, digits) => {
      const place = digits.length - 1 - i;
      const to = Number(el.textContent);
      const old = before.at(-1 - Number(el.dataset.place));
      const from = old && /\d/.test(old) ? Number(old) : 0;
      if (from === to) return;
      const steps = Math.abs(to - from);
      const up = to > from;
      el.dataset.trail = Array.from({ length: steps }, (_, n) => (up ? from + n : to + n + 1)).join('\n');
      el.style.setProperty('--shift', (to - from) * 100 + '%');
      el.style.setProperty('--stagger-digit', Math.min(7, place) * 24 + 'ms');
      el.dataset.direction = up ? 'up' : 'down';
    });
  }, [value]);
  if (!/\d/.test(value)) return <>{value}</>;
  return (
    <span
      className="rolling"
      ref={root}
      role="img"
      aria-label={value}
      onAnimationEnd={(event) => {
        if (event.animationName === 'roll-digit') (event.target as HTMLElement).removeAttribute('data-trail');
      }}
    >
      {Array.from(value, (char, i) => {
        const place = value.length - i - 1;
        return /\d/.test(char) ? (
          <span className="digit" key={place}>
            <span className="wheel" key={char} data-place={place}>
              {char}
            </span>
          </span>
        ) : (
          char
        );
      })}
    </span>
  );
});
