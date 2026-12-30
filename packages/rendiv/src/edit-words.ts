import { staticFile } from './static-file';
import type { EditClip } from './types/edit';

/** A spoken word and its time in the voice file, in seconds. */
export interface EditWord {
  text: string;
  start: number;
  end: number;
}

/** A spoken word on the timeline, in frames counted from the start of the section. */
export interface PlacedWord {
  /** Its number in the transcript. */
  index: number;
  text: string;
  at: number;
  end: number;
}

interface RawWord { word: string; start: number; end: number }

/** The words of a Whisper transcript in the public folder. */
export async function loadWords(file: string): Promise<EditWord[]> {
  const response = await fetch(staticFile(file));
  if (!response.ok) throw new Error(`${file} was not found`);
  const data = await response.json() as { segments?: { words?: RawWord[] }[]; words?: RawWord[] };
  const words = data.words ?? (data.segments ?? []).flatMap((segment) => segment.words ?? []);
  return words.map(({ word, start, end }) => ({ text: word.trim(), start, end }));
}

/** The words that are heard in a voice clip, where they are heard. */
export function placeWords(clip: EditClip, words: EditWord[], fps: number): PlacedWord[] {
  const { at, len, in: skip = 0, speed = 1 } = clip;
  const frame = (seconds: number) => (seconds * fps - skip) / speed;
  return words.flatMap(({ text, start, end }, index) => {
    const from = frame(start);
    return from >= 0 && from < len
      ? [{ index, text, at: at + Math.round(from), end: at + Math.min(len, Math.round(frame(end))) }]
      : [];
  });
}

export interface EditCaption {
  text: string;
  at: number;
  end: number;
}

const WORDS_PER_CAPTION = 5;

/** Short lines to read along: a new one after a punctuation mark or five words. */
export function makeCaptions(words: PlacedWord[]): EditCaption[] {
  const captions: EditCaption[] = [];
  let line: PlacedWord[] = [];
  words.forEach((word, i) => {
    line.push(word);
    if (line.length < WORDS_PER_CAPTION && !/[.,?!]$/.test(word.text) && i < words.length - 1) return;
    captions.push({ text: line.map((w) => w.text).join(' '), at: line[0].at, end: word.end });
    line = [];
  });
  return captions;
}
