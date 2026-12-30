import React from 'react';
import { Fill, spring, useCompositionConfig, useFrame } from '@rendiv/core';
import { FONT, SUN } from './Space';

/** A small label for the overlay track. */
export const Note: React.FC<{ text?: string }> = ({ text = 'More precisely: 29.5' }) => {
  const { fps } = useCompositionConfig();
  const x = spring({ frame: useFrame(), fps, config: { damping: 18 } });
  return (
    <Fill>
      <div style={{ position: 'absolute', left: 90, bottom: 90, padding: '18px 34px', borderLeft: `10px solid ${SUN}`, background: '#0b1020e6', color: '#fff', font: `600 48px ${FONT}`, transform: `translateX(${(x - 1) * 900}px)` }}>{text}</div>
    </Fill>
  );
};
