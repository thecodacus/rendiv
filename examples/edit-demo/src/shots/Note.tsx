import React from 'react';
import { Fill, spring, useCompositionConfig, useFrame } from '@rendiv/core';
import { FONT, SUN } from './Space';

/** A small label that slides in, to lay over another shot. */
export const defaultProps = { text: 'More precisely: 29.5' };

export const durationInFrames = 45;

export const Note: React.FC<typeof defaultProps> = ({ text }) => {
  const { fps } = useCompositionConfig();
  const x = spring({ frame: useFrame(), fps, config: { damping: 18 } });
  return (
    <Fill>
      <div style={{ position: 'absolute', left: 90, bottom: 90, padding: '18px 34px', borderLeft: `10px solid ${SUN}`, background: '#0b1020e6', color: '#fff', font: `600 48px ${FONT}`, transform: `translateX(${(x - 1) * 900}px)` }}>{text}</div>
    </Fill>
  );
};
