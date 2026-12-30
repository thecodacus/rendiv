import React from 'react';
import { useFrame } from '@rendiv/core';
import { INK, Space, SUN } from './Space';

interface DayCounterProps {
  days?: number;
  /** Frames per day. */
  every?: number;
}

/** The clip in the edit follows this length. Try another number here, or in the props of the clip. */
export const dayCounterLength = ({ days = 29, every = 3 }: DayCounterProps): number => 8 + days * every;

export const DayCounter: React.FC<DayCounterProps> = ({ days = 29, every = 3 }) => {
  const day = Math.min(days, Math.floor(useFrame() / every) + 1);
  return (
    <Space>
      <text x="960" y="520" textAnchor="middle" fontSize="380" fontWeight="800" fill={SUN}>{day}</text>
      <text x="960" y="640" textAnchor="middle" fontSize="64" fill={INK}>Earth days</text>
      {Array.from({ length: days }, (_, i) => (
        <circle key={i} cx={960 + (i - (days - 1) / 2) * 50} cy="800" r="17" fill={i < day ? SUN : '#333957'} />
      ))}
    </Space>
  );
};
