import React from 'react';
import { interpolate, useFrame } from '@rendiv/core';
import { INK, Moon, Space } from './Space';

/** The same side of the Moon, coming a little closer. */
export const durationInFrames = 63;

export const SameSide: React.FC = () => {
  const frame = useFrame();
  return (
    <Space>
      <Moon x={960} y={470} r={interpolate(frame, [0, 63], [290, 320])} />
      <text x="960" y="970" textAnchor="middle" fontSize="84" fontWeight="700" fill={INK}>Always this side</text>
    </Space>
  );
};
