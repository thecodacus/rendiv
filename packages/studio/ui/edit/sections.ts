import type { EditClip, EditData, EditShots } from '@rendiv/core';
import { TRACKS } from './format';
import type { Word } from './media';
import { endOf } from './operations';

/** A section at its place in the whole video. */
export interface PlacedSection {
  edit: EditData;
  start: number;
  length: number;
}

export interface Selection {
  section: string;
  id: string;
}

export function placeSections(edits: EditData[]): PlacedSection[] {
  let start = 0;
  return edits.map((edit) => {
    const length = Math.max(1, ...TRACKS.flatMap((track) => edit.tracks[track].map(endOf)));
    const placed = { edit, start, length };
    start += length;
    return placed;
  });
}

export const totalLength = (sections: PlacedSection[]): number =>
  sections.reduce((sum, section) => sum + section.length, 0);

export const sectionAt = (sections: PlacedSection[], frame: number): PlacedSection =>
  sections.find((s) => frame < s.start + s.length) ?? sections[sections.length - 1];

/** The length a shot has by itself, or undefined for files and unknown shots. */
export function shotLength(shots: EditShots, clip: Pick<EditClip, 'shot' | 'props'>): number | undefined {
  const shot = clip.shot === undefined ? undefined : shots[clip.shot];
  if (!shot) return undefined;
  return typeof shot.durationInFrames === 'function' ? shot.durationInFrames({ ...shot.defaultProps, ...clip.props }) : shot.durationInFrames;
}

export interface PlacedWord {
  key: string;
  text: string;
  at: number;
}

/** The spoken words at their place in the video, after all cuts in the voice. */
export function placeWords(sections: PlacedSection[], words: ReadonlyMap<string, Word[]>, fps: number): PlacedWord[] {
  return sections.flatMap(({ edit, start }) => edit.tracks.VO.flatMap((clip) => {
    const { words: file, in: skip = 0, speed = 1 } = clip;
    return (file === undefined ? [] : words.get(file) ?? []).flatMap((word, i) => {
      const at = (word.start * fps - skip) / speed;
      return at >= 0 && at < clip.len
        ? [{ key: `${edit.section}/${clip.id}/${i}`, text: word.text, at: start + clip.at + Math.round(at) }]
        : [];
    });
  }));
}

/** Minutes, seconds and frames. */
export function timecode(frame: number, fps: number, withFrames = true): string {
  const f = Math.max(0, Math.round(frame));
  const two = (n: number) => String(n).padStart(2, '0');
  const time = `${Math.floor(f / fps / 60)}:${two(Math.floor(f / fps) % 60)}`;
  return withFrames ? `${time}:${two(Math.floor(f % fps))}` : time;
}
