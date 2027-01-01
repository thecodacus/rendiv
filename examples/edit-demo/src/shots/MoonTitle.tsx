import React from 'react';
import { interpolate, spring, useCompositionConfig, useFrame } from '@rendiv/core';
import { INK, Moon, Space } from './Space';

/** The title of the video, over a full moon that slides up from below. The words come in once the Moon has settled. */
export const durationInFrames = 73;

export const MoonTitle: React.FC = () => {
  const frame = useFrame();
  const { fps } = useCompositionConfig();
  const rise = spring({ frame, fps, config: { damping: 16 } });
  const text = interpolate(frame, [12, 26], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
  return (
    <Space>
      <Moon x={960} y={1000 - rise * 560} r={250} turn={frame * 0.15} />
      <text x="960" y={920 - text * 20} opacity={text} textAnchor="middle" fontSize="104" fontWeight="700" fill={INK}>A day on the Moon</text>
    </Space>
  );
};
