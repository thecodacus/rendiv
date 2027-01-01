import React from 'react';
import { interpolate, useFrame } from '@rendiv/core';
import { Space, SUN } from './Space';

/** The Sun creeps up over the grey ground of the Moon. */
export const durationInFrames = 57;

export const Sunrise: React.FC = () => {
  const frame = useFrame();
  const y = interpolate(frame, [0, 56], [900, 480], { extrapolateRight: 'clamp' });
  return (
    <Space>
      <circle cx="1240" cy={y} r="300" fill={SUN} opacity="0.12" />
      <circle cx="1240" cy={y} r="120" fill={SUN} />
      <path d="M0 860 Q960 640 1920 860 V1080 H0Z" fill="#8f8a7d" />
      <ellipse cx="520" cy="890" rx="150" ry="34" fill="#6f6a5f" />
      <ellipse cx="1010" cy="960" rx="230" ry="46" fill="#6f6a5f" />
      <ellipse cx="1480" cy="880" rx="110" ry="22" fill="#6f6a5f" />
    </Space>
  );
};
