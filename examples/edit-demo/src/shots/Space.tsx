import React from 'react';
import { Fill } from '@rendiv/core';

export const INK = '#f3ead7';
export const SUN = '#ffb648';
export const FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif';

const STARS = Array.from({ length: 70 }, (_, i) => ({ x: (i * 733) % 1920, y: (i * 419) % 1080, r: 1 + (i % 3) }));

/** Dark sky with stars. Every shot plays in front of it. */
export const Space: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <Fill style={{ background: 'linear-gradient(#0a0f1f, #161a33)' }}>
    <svg viewBox="0 0 1920 1080" width="1920" height="1080" fontFamily={FONT}>
      {STARS.map((s, i) => <circle key={i} cx={s.x} cy={s.y} r={s.r} fill="#fff" opacity={0.25 + (i % 4) * 0.12} />)}
      {children}
    </svg>
  </Fill>
);

/** The Moon, with the side that looks at the Earth marked by its dark patches. */
export const Moon: React.FC<{ x: number; y: number; r: number; turn?: number }> = ({ x, y, r, turn = 0 }) => (
  <g transform={`translate(${x} ${y}) rotate(${turn}) scale(${r / 100})`}>
    <circle r="100" fill="#d9d4c7" />
    <circle cx="-42" cy="-22" r="27" fill="#a9a497" />
    <circle cx="-50" cy="28" r="17" fill="#a9a497" />
    <circle cx="-12" cy="14" r="12" fill="#b8b3a6" />
    <circle cx="44" cy="-38" r="9" fill="#c6c1b4" />
  </g>
);
