import { spawn, spawnSync } from 'node:child_process';
import path from 'node:path';
import fs from 'node:fs';

import ffmpegStatic from 'ffmpeg-static';

import { buildAudioGraph } from './audio-graph.js';
import type { AudioSourceInfo } from './types.js';

const ffmpegPath: string = ffmpegStatic as unknown as string;

/** Check if a file contains an audio stream using ffmpeg probe. */
function hasAudioStream(filePath: string): boolean {
  const result = spawnSync(ffmpegPath, ['-i', filePath, '-hide_banner'], {
    encoding: 'utf-8',
    timeout: 5000,
  });
  const output = result.stderr || '';
  return /Stream #\d+:\d+.*Audio:/.test(output);
}

export interface StitchOptions {
  framesDir: string;
  /** Number of the first frame in `framesDir`, when only a part of the video was rendered. Default: 0 */
  firstFrame?: number;
  outputPath: string;
  fps: number;
  codec?: 'mp4' | 'webm';
  crf?: number;
  pixelFormat?: string;
  /** FFmpeg encoding preset (e.g. ultrafast, fast, medium, slow, veryslow). Only applies to H.264 encoders. */
  encodingPreset?: string;
  /** Video encoder override (e.g. libx264, h264_videotoolbox, h264_nvenc, libvpx-vp9). */
  videoEncoder?: string;
  /** Image format used for intermediate frames. Default: png */
  imageFormat?: 'png' | 'jpeg';
  /** Called about twice a second with the number of frames that are in the video so far. */
  onProgress?: (encodedFrames: number) => void;
  /** Audio sources collected from Audio/Video components */
  audioSources?: AudioSourceInfo[];
  /** Root directory where static files are served from (for resolving audio src URLs) */
  assetsDir?: string;
}

export async function stitchFramesToVideo(options: StitchOptions): Promise<void> {
  const {
    framesDir,
    firstFrame = 0,
    outputPath,
    fps,
    codec = 'mp4',
    crf = 18,
    pixelFormat = 'yuv420p',
    encodingPreset,
    videoEncoder,
    imageFormat = 'png',
    audioSources = [],
    assetsDir,
    onProgress,
  } = options;

  const ext = imageFormat === 'jpeg' ? 'jpeg' : 'png';
  const inputPattern = path.join(framesDir, `frame-%06d.${ext}`);

  // Resolve audio sources to absolute file paths, filtering out missing files
  const resolvedAudio: Array<AudioSourceInfo & { filePath: string }> = [];
  if (assetsDir && audioSources.length > 0) {
    for (const source of audioSources) {
      const cleaned = source.src.startsWith('/') ? source.src.slice(1) : source.src;
      const filePath = path.resolve(assetsDir, cleaned);
      if (fs.existsSync(filePath)) {
        // Video-type sources may not have an audio track (e.g. screen recordings).
        // Probe the file and skip it if no audio stream is present.
        if (source.type === 'video' && !hasAudioStream(filePath)) {
          continue;
        }
        resolvedAudio.push({ ...source, filePath });
      } else {
        console.warn(`[rendiv] Audio source not found: ${filePath} (src: ${source.src})`);
      }
    }
  }

  const args: string[] = [
    '-y',
    '-framerate', String(fps),
    '-start_number', String(firstFrame),
    '-i', inputPattern,
  ];

  // Add each audio source as an input
  for (const audio of resolvedAudio) {
    args.push('-i', audio.filePath);
  }

  if (resolvedAudio.length > 0) {
    args.push('-filter_complex', buildAudioGraph(resolvedAudio, fps, firstFrame));
    args.push('-map', '0:v', '-map', '[aout]');
  }

  if (codec === 'mp4') {
    const encoder = videoEncoder ?? 'libx264';
    args.push('-c:v', encoder, '-crf', String(crf));
    if (encodingPreset) {
      args.push('-preset', encodingPreset);
    }
    args.push('-pix_fmt', pixelFormat, '-movflags', '+faststart');
    if (resolvedAudio.length > 0) {
      args.push('-c:a', 'aac', '-b:a', '192k');
    }
  } else {
    const encoder = videoEncoder ?? 'libvpx-vp9';
    args.push('-c:v', encoder, '-crf', String(crf), '-b:v', '0');
    if (resolvedAudio.length > 0) {
      args.push('-c:a', 'libopus', '-b:a', '128k');
    }
  }

  // The sound goes on in silence for ever, so the video decides how long the output is
  args.push('-shortest');

  args.push('-progress', 'pipe:1', outputPath);

  return new Promise((resolve, reject) => {
    const proc = spawn(ffmpegPath, args, { stdio: ['ignore', 'pipe', 'pipe'] });

    proc.stdout.on('data', (data: Buffer) => {
      for (const [, frame] of data.toString().matchAll(/^frame=\s*(\d+)$/gm)) onProgress?.(Number(frame));
    });

    let stderrData = '';
    proc.stderr.on('data', (data: Buffer) => {
      stderrData += data.toString();
    });

    proc.on('close', (code) => {
      if (code === 0) {
        resolve();
      } else {
        reject(new Error(`FFmpeg exited with code ${code}:\n${stderrData}`));
      }
    });

    proc.on('error', (err) => {
      reject(new Error(`Failed to spawn FFmpeg: ${err.message}`));
    });
  });
}
