import { useEffect, useState } from 'react';

const IMAGE = /\.(png|jpe?g|gif|webp|avif|svg|bmp)$/i;
const VIDEO = /\.(mp4|webm|mov|m4v|mkv)$/i;
const SOUND = /\.(mp3|wav|ogg|aac|flac|m4a)$/i;

export function kindOf(file: string): 'image' | 'video' | 'sound' | null {
  return IMAGE.test(file) ? 'image' : VIDEO.test(file) ? 'video' : SOUND.test(file) ? 'sound' : null;
}

/** Same address as `staticFile` gives the composition, so the browser loads a file once. */
export const fileUrl = (file: string): string => `/${file}`;

const once = <T,>(load: (key: string) => Promise<T>) => {
  const results = new Map<string, Promise<T>>();
  return (key: string): Promise<T> => {
    let result = results.get(key);
    if (!result) {
      result = load(key);
      results.set(key, result);
      result.catch(() => results.delete(key));
    }
    return result;
  };
};

/** Length of a video or sound file in seconds. */
export const loadDuration = once((file) => new Promise<number>((resolve, reject) => {
  const media = document.createElement(kindOf(file) === 'video' ? 'video' : 'audio');
  media.preload = 'metadata';
  media.onloadedmetadata = () => resolve(media.duration);
  media.onerror = () => reject(new Error(`${file} could not be read`));
  media.src = fileUrl(file);
}));

export interface Word {
  text: string;
  /** Seconds in the voice file. */
  start: number;
  end: number;
}

/** The words of a Whisper transcript. */
export const loadWords = once(async (file): Promise<Word[]> => {
  const response = await fetch(fileUrl(file));
  if (!response.ok) throw new Error(`${file} was not found`);
  const data = await response.json() as { segments?: { words?: RawWord[] }[]; words?: RawWord[] };
  const words = data.words ?? (data.segments ?? []).flatMap((segment) => segment.words ?? []);
  return words.map(({ word, start, end }) => ({ text: word.trim(), start, end }));
});

interface RawWord { word: string; start: number; end: number }

/** What the loads for all `keys` have given so far. */
export function useLoaded<T>(load: (key: string) => Promise<T>, keys: string[]): ReadonlyMap<string, T> {
  const [loaded, setLoaded] = useState<ReadonlyMap<string, T>>(new Map());
  const list = [...new Set(keys)].sort().join('\n');
  useEffect(() => {
    let active = true;
    for (const key of list ? list.split('\n') : []) {
      load(key).then((value) => {
        if (active) setLoaded((map) => (map.get(key) === value ? map : new Map(map).set(key, value)));
      }, () => {});
    }
    return () => { active = false; };
  }, [load, list]);
  return loaded;
}

// ---- pictures of video files ----

let videoQueue: Promise<unknown> = Promise.resolve();
const videoPictures = new Map<string, Promise<string>>();

/** One frame of a video as a small picture. One video is open at a time. */
export function videoPicture(file: string, seconds: number): Promise<string> {
  const key = `${file}@${seconds.toFixed(2)}`;
  let picture = videoPictures.get(key);
  if (!picture) {
    picture = videoQueue.then(() => grab(file, seconds));
    videoQueue = picture.catch(() => videoPictures.delete(key));
    videoPictures.set(key, picture);
  }
  return picture;
}

function grab(file: string, seconds: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const video = document.createElement('video');
    const done = (finish: () => void) => {
      finish();
      video.removeAttribute('src');
      video.load();
    };
    video.muted = true;
    video.preload = 'auto';
    video.onloadedmetadata = () => { video.currentTime = Math.min(seconds, Math.max(0, video.duration - 0.05)); };
    video.onseeked = () => done(() => {
      const canvas = document.createElement('canvas');
      canvas.width = 320;
      canvas.height = Math.round(320 * video.videoHeight / video.videoWidth);
      canvas.getContext('2d')!.drawImage(video, 0, 0, canvas.width, canvas.height);
      resolve(canvas.toDataURL('image/jpeg', 0.7));
    });
    video.onerror = () => done(() => reject(new Error(`${file} could not be read`)));
    video.src = fileUrl(file);
  });
}
