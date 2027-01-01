import React, { useEffect, useState } from 'react';
import { extractWaveform } from '../timeline/waveform';
import { fileUrl } from './media';

const SAMPLES = 4000;

interface WaveProps {
  file: string;
  /** Part of the file that is played, from 0 to 1. */
  from: number;
  to: number;
  width: number;
  /** Part of the clip in which the sound fades, from 0 to 1. */
  fadeIn: number;
  fadeOut: number;
}

/** The loudness of a sound as a plain shape. */
export const Wave: React.FC<WaveProps> = React.memo(({ file, from, to, width, fadeIn, fadeOut }) => {
  const [peaks, setPeaks] = useState<Float32Array | null>(null);
  useEffect(() => {
    let active = true;
    extractWaveform(fileUrl(file), SAMPLES).then((data) => { if (active) setPeaks(data); }, () => {});
    return () => { active = false; };
  }, [file]);
  if (!peaks) return null;

  const steps = Math.max(2, Math.min(600, Math.round(width / 3), Math.ceil((to - from) * SAMPLES)));
  const top: string[] = [];
  const bottom: string[] = [];
  for (let i = 0; i <= steps; i++) {
    const part = i / steps;
    const loud = Math.min(1, fadeIn ? part / fadeIn : 1) * Math.min(1, fadeOut ? (1 - part) / fadeOut : 1);
    const height = 1.5 + (peaks[Math.floor((from + part * (to - from)) * SAMPLES)] ?? 0) * 44 * loud;
    const x = (part * 100).toFixed(2);
    top.push(`${x},${(50 - height).toFixed(1)}`);
    bottom.unshift(`${x},${(50 + height).toFixed(1)}`);
  }
  return (
    <svg className="wave" viewBox="0 0 100 100" preserveAspectRatio="none">
      <polygon points={`${top.join(' ')} ${bottom.join(' ')}`} />
    </svg>
  );
});
