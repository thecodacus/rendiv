import type { AudioSourceInfo } from './types.js';

/**
 * The FFmpeg filter graph that puts every sound at its place and mixes them into [aout].
 * Input 0 is the picture, so the first sound is input 1. The result never ends: use it with -shortest.
 * It is mixed as for the whole video and then cut, so a part that begins at `firstFrame` sounds as it does in there.
 */
export function buildAudioGraph(sources: AudioSourceInfo[], fps: number, firstFrame: number): string {
  const parts = sources.map((source, i) => `[${i + 1}:a]${soundFilters(source, fps).join(',')}[a${i}]`);
  const inputs = sources.map((_, i) => `[a${i}]`).join('');
  const cut = firstFrame > 0 ? `,atrim=start=${(firstFrame / fps).toFixed(6)},asetpts=PTS-STARTPTS` : '';
  return `${parts.join(';')};${inputs}amix=inputs=${sources.length}:duration=longest:normalize=0,apad${cut}[aout]`;
}

function soundFilters(source: AudioSourceInfo, fps: number): string[] {
  const { startAtFrame, startFrom, durationInFrames, playbackRate, volume, fadeIn, fadeOut } = source;
  const filters: string[] = [];

  // Trim from the *source* file. When playbackRate != 1 the source is consumed faster or slower than real time,
  // so more or less of it is needed. After atempo its length is durationInFrames / fps.
  const trim = [`start=${(startFrom / fps).toFixed(6)}`];
  if (Number.isFinite(durationInFrames)) trim.push(`duration=${((durationInFrames / fps) * playbackRate).toFixed(6)}`);
  filters.push(`atrim=${trim.join(':')}`, 'asetpts=PTS-STARTPTS');

  if (playbackRate !== 1) filters.push(...buildAtempoChain(playbackRate));

  const delayMs = Math.round((startAtFrame / fps) * 1000);
  if (delayMs > 0) filters.push(`adelay=${delayMs}|${delayMs}`);

  // After the delay the time of the sound is the time of the video.
  if (fadeIn) filters.push(`afade=t=in:st=${(fadeIn.from / fps).toFixed(6)}:d=${(fadeIn.frames / fps).toFixed(6)}`);
  if (fadeOut) filters.push(`afade=t=out:st=${(fadeOut.from / fps).toFixed(6)}:d=${(fadeOut.frames / fps).toFixed(6)}`);

  if (volume !== 1) filters.push(`volume=${volume.toFixed(4)}`);
  return filters;
}

/**
 * FFmpeg's atempo filter only supports values in [0.5, 100].
 * For rates outside this range, chain multiple atempo filters.
 */
function buildAtempoChain(rate: number): string[] {
  const filters: string[] = [];
  let remaining = rate;

  if (remaining < 0.5) {
    while (remaining < 0.5) {
      filters.push('atempo=0.5');
      remaining /= 0.5;
    }
  } else if (remaining > 100) {
    while (remaining > 100) {
      filters.push('atempo=100');
      remaining /= 100;
    }
  }

  filters.push(`atempo=${remaining.toFixed(6)}`);
  return filters;
}
