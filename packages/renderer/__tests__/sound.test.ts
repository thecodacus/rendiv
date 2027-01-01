import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import ffmpeg from 'ffmpeg-static';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { stitchFramesToVideo } from '../src/stitch-frames-to-video';
import type { AudioSourceInfo } from '../src/types';

const RATE = 8000;
const FPS = 30;
const FRAMES = 90;
const run = (...args: string[]) => {
  const { status, stdout, stderr } = spawnSync(ffmpeg as unknown as string, ['-y', '-loglevel', 'error', ...args]);
  if (status !== 0) throw new Error(stderr.toString());
  return stdout;
};

let dir: string;
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'rendiv-test-'));
  mkdirSync(join(dir, 'frames'));
  run('-f', 'lavfi', '-i', `color=red:s=32x32:r=${FPS}:d=${FRAMES / FPS}`, '-start_number', '0', join(dir, 'frames/frame-%06d.png'));
  // Two seconds of silence, then a tone: shows which part of the file is played.
  run('-f', 'lavfi', '-i', 'sine=440:duration=5', '-af', "volume='if(lt(t,2),0,1)':eval=frame", join(dir, 'late.wav'));
  run('-f', 'lavfi', '-i', 'sine=440:duration=5', join(dir, 'tone.wav'));
});
afterAll(() => rmSync(dir, { recursive: true }));

const tone: AudioSourceInfo = { type: 'audio', src: '/tone.wav', startAtFrame: 0, startFrom: 0, durationInFrames: FRAMES, volume: 1, playbackRate: 1 };

/** Loudness of the finished video, asked for a frame. 1 is the tone itself. */
async function stitch(audioSources: AudioSourceInfo[], firstFrame = 0) {
  const video = join(dir, 'out.mp4');
  await stitchFramesToVideo({ framesDir: join(dir, 'frames'), outputPath: video, fps: FPS, audioSources, assetsDir: dir, firstFrame });
  const raw = run('-i', video, '-map', '0:a', '-ac', '1', '-ar', String(RATE), '-f', 's16le', '-');
  const sound = new Int16Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
  const frames = run('-i', video, '-map', '0:v', '-f', 'rawvideo', '-pix_fmt', 'gray', '-').length / (32 * 32);
  const loud = (frame: number) => {
    const middle = Math.round((frame / FPS) * RATE);
    const part = sound.subarray(middle - 160, middle + 160);
    return Math.sqrt(part.reduce((sum, v) => sum + v * v, 0) / part.length) / (4096 / Math.SQRT2);
  };
  return { frames, loud };
}

it('tells how many frames are in the video', async () => {
  const seen: number[] = [];
  await stitchFramesToVideo({ framesDir: join(dir, 'frames'), outputPath: join(dir, 'out.mp4'), fps: FPS, onProgress: (frames) => seen.push(frames) });
  expect(seen.at(-1)).toBe(FRAMES);
});

describe('the sound of a video', () => {
  it('does not end the video when the last sound has ended', async () => {
    const { frames, loud } = await stitch([{ ...tone, startAtFrame: 10, durationInFrames: 20 }]);
    expect(frames).toBe(FRAMES);
    expect([5, 20, 40].map(loud).map(Math.round)).toEqual([0, 1, 0]);
  });

  it('plays a sound without a length to the end', async () => {
    const { frames, loud } = await stitch([{ ...tone, durationInFrames: Infinity }]);
    expect(frames).toBe(FRAMES);
    expect(loud(80)).toBeCloseTo(1, 1);
  });

  it('starts inside the file', async () => {
    const { loud } = await stitch([{ ...tone, src: '/late.wav', startFrom: 45, playbackRate: 1.5 }]);
    expect([4, 20].map(loud).map(Math.round)).toEqual([0, 1]);
  });

  it('fades at the place given in the video, also when the sound begins later', async () => {
    const { loud } = await stitch([
      { ...tone, startAtFrame: 20, durationInFrames: 60, volume: 0.8, fadeIn: { from: 10, frames: 40 }, fadeOut: { from: 60, frames: 20 } },
      { ...tone, src: '/late.wav', durationInFrames: 30 },
    ]);
    expect(loud(15)).toBeCloseTo(0, 1);
    expect(loud(30)).toBeCloseTo(0.4, 1);
    expect(loud(55)).toBeCloseTo(0.8, 1);
    expect(loud(70)).toBeCloseTo(0.4, 1);
    expect(loud(85)).toBeCloseTo(0, 1);
  });

  it('of a part is that of the whole video at the same moment', async () => {
    const sounds: AudioSourceInfo[] = [
      { ...tone, durationInFrames: 20 },
      { ...tone, src: '/late.wav', startAtFrame: 5, startFrom: 40, durationInFrames: 60, volume: 0.6 },
      { ...tone, startAtFrame: 30, durationInFrames: 50, playbackRate: 1.5, volume: 0.3, fadeIn: { from: 30, frames: 40 }, fadeOut: { from: 70, frames: 10 } },
    ];
    const whole = await stitch(sounds);
    // The frames of a part keep their numbers.
    const part = await stitch(sounds, 40);
    expect(part.frames).toBe(FRAMES - 40);
    for (const frame of [2, 15, 28, 35, 45]) expect(part.loud(frame)).toBeCloseTo(whole.loud(40 + frame), 1);
    expect(part.loud(2)).toBeGreaterThan(0.4);
  });
});
