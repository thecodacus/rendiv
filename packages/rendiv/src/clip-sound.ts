import { createContext } from 'react';

/** What a clip of an edit does to the sounds inside it. Frames are those of the composition. */
export interface ClipSound {
  /** The clip is heard from here … */
  from: number;
  /** … to here. */
  to: number;
  /** Frames the sounds inside count for one frame of the composition. */
  speed: number;
  fadeIn?: SoundFade;
  fadeOut?: SoundFade;
  /** Loudness at the current frame, for the player. A render uses the fades instead. */
  gain: number;
}

export interface SoundFade {
  from: number;
  frames: number;
}

export const ClipSoundContext = createContext<ClipSound | null>(null);

interface Sound {
  type: 'audio' | 'video';
  src: string;
  durationInFrames: number;
  startFrom: number;
  volume: number;
  playbackRate: number;
}

/**
 * Tells the renderer about a sound that starts at each of `starts`.
 * Entries are kept when the component goes away, because the renderer collects them after the last frame.
 */
export function registerSound(sound: Sound, starts: number[], clip: ClipSound | null): void {
  if (typeof window === 'undefined') return;
  const w = window as unknown as Record<string, unknown>;
  const sources = (w.__RENDIV_AUDIO_SOURCES__ ??= new Map<string, unknown>()) as Map<string, unknown>;
  for (const start of starts) {
    const entry = clip ? insideClip(sound, start, clip) : { ...sound, startAtFrame: start };
    if (entry) sources.set(Object.values(entry).map((value) => JSON.stringify(value)).join('|'), entry);
  }
}

/** The part of a sound that is heard in its clip, or null when there is none. */
function insideClip(sound: Sound, start: number, { from, to, speed, fadeIn, fadeOut }: ClipSound) {
  const begins = from + (start - from) / speed;
  const heardFrom = Math.max(from, begins);
  const heardTo = Math.min(to, begins + sound.durationInFrames / speed);
  if (heardFrom >= heardTo) return null;
  return {
    ...sound,
    startAtFrame: heardFrom,
    durationInFrames: heardTo - heardFrom,
    startFrom: sound.startFrom + (heardFrom - begins) * sound.playbackRate,
    ...(fadeIn && { fadeIn }),
    ...(fadeOut && { fadeOut }),
  };
}
