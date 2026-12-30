import React from 'react';
import { useFrame } from '@rendiv/core';
import { INK, Space, SUN } from './Space';

/** Counts the Earth days until the next sunrise, one dot for each. The length of the shot follows from its props. */
export const defaultProps = { days: 29, framesPerDay: 3, color: SUN };

export const durationInFrames = ({ days, framesPerDay }: typeof defaultProps): number => 8 + days * framesPerDay;

export const DayCounter: React.FC<typeof defaultProps> = ({ days, framesPerDay, color }) => {
  const day = Math.min(days, Math.floor(useFrame() / framesPerDay) + 1);
  return (
    <Space>
      <text x="960" y="520" textAnchor="middle" fontSize="380" fontWeight="800" fill={color}>{day}</text>
      <text x="960" y="640" textAnchor="middle" fontSize="64" fill={INK}>Earth days</text>
      {Array.from({ length: days }, (_, i) => (
        <circle key={i} cx={960 + (i - (days - 1) / 2) * 50} cy="800" r="17" fill={i < day ? color : '#333957'} />
      ))}
    </Space>
  );
};
