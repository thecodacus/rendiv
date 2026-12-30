import React from 'react';
import { useFrame } from '@rendiv/core';
import { Moon, Space } from './Space';

/** The Moon goes around the Earth, once in this shot. */
export const durationInFrames = 123;

export const Orbit: React.FC = () => {
  const angle = useFrame() * 3 - 60;
  const a = (angle * Math.PI) / 180;
  return (
    <Space>
      <circle cx="960" cy="540" r="360" fill="none" stroke="#fff" strokeOpacity="0.25" strokeWidth="3" strokeDasharray="6 16" />
      <circle cx="960" cy="540" r="140" fill="#2f74bd" />
      <path d="M880 470c50-30 110-10 110 30s-60 40-50 80-60 50-80 0-20-90 20-110zM1030 560c30-10 50 20 40 50s-50 40-60 10 0-50 20-60z" fill="#5c9a5e" />
      <Moon x={960 + 360 * Math.cos(a)} y={540 + 360 * Math.sin(a)} r={70} turn={angle} />
    </Space>
  );
};
