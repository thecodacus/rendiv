import type { EditClip, EditData, EditTrackName } from '@rendiv/core';
import { TRACKS } from './format';

// Everything the Edit room can do to one section, as plain functions from an edit to a new edit.
// Frames count from the start of the section.

/** Shortest clip that can be made by dragging an edge. */
export const MIN_LENGTH = 5;

const PREFIX: Record<EditTrackName, string> = { V2: 'c', V1: 'c', VO: 'v', FX: 's', MU: 'm' };
const IMAGE = /\.(png|jpe?g|gif|webp|avif|svg|bmp)$/i;

export const endOf = (clip: EditClip): number => clip.at + clip.len;
export const isPicture = (track: EditTrackName): boolean => track === 'V1' || track === 'V2';
/** A still image has no start to skip and no end. */
export const isStill = (clip: EditClip): boolean => clip.file !== undefined && IMAGE.test(clip.file);

export function findClip(edit: EditData, id: string): { clip: EditClip; track: EditTrackName } | undefined {
  for (const track of TRACKS) {
    const clip = edit.tracks[track].find((c) => c.id === id);
    if (clip) return { clip, track };
  }
  return undefined;
}

export function newId(edit: EditData, track: EditTrackName): string {
  const numbers = TRACKS.flatMap((t) => edit.tracks[t])
    .filter((clip) => clip.id.startsWith(PREFIX[track]))
    .map((clip) => parseInt(clip.id.slice(1), 10) || 0);
  return PREFIX[track] + String(Math.max(0, ...numbers) + 1).padStart(2, '0');
}

/** Rebuilds the edit from clips with their track, in the order they play. */
function build(edit: EditData, clips: { clip: EditClip; track: EditTrackName }[]): EditData {
  const tracks = {} as EditData['tracks'];
  for (const track of TRACKS) {
    tracks[track] = clips.filter((c) => c.track === track).map((c) => c.clip).sort((a, b) => a.at - b.at);
  }
  return { ...edit, tracks };
}

const all = (edit: EditData) => TRACKS.flatMap((track) => edit.tracks[track].map((clip) => ({ clip, track })));

const mapClips = (edit: EditData, fn: (clip: EditClip, track: EditTrackName) => EditClip): EditData =>
  build(edit, all(edit).map(({ clip, track }) => ({ track, clip: fn(clip, track) })));

/** Cuts `frames` off the start of a clip. What stays keeps its place in time. */
function cutStart(clip: EditClip, frames: number): EditClip {
  const cut: EditClip = { ...clip, at: clip.at + frames, len: clip.len - frames };
  if (!isStill(clip)) {
    const skip = Math.max(0, Math.round((clip.in ?? 0) + frames * (clip.speed ?? 1)));
    if (skip) cut.in = skip;
    else delete cut.in;
  }
  return trimmed(cut);
}

const cutEnd = (clip: EditClip, end: number): EditClip => trimmed({ ...clip, len: end - clip.at });

/** Where a clip is cut in two, neither part gets a transition or fade there. */
const firstPart = ({ fadeOut: _, ...clip }: EditClip, end: number): EditClip => cutEnd(clip, end);
const secondPart = ({ enter: _, fadeIn: __, ...clip }: EditClip, frames: number, id: string): EditClip => ({ ...cutStart(clip, frames), id });

/** Only a shot has a length of its own to follow. */
const trimmed = (clip: EditClip): EditClip => (clip.shot === undefined ? clip : { ...clip, trimmed: true });

/** The clip wins its place: what it covers on its track is cut away. Sound effects may lie over each other. */
function overwrite(edit: EditData, id: string): EditData {
  const { clip: top, track } = findClip(edit, id)!;
  if (track === 'FX') return edit;
  const gone = new Set<string>();
  let result = edit;
  const clips = all(edit).flatMap((entry) => {
    const { clip } = entry;
    if (entry.track !== track || clip.id === id || clip.at >= endOf(top) || endOf(clip) <= top.at) return [entry];
    const parts: EditClip[] = [];
    if (clip.at < top.at) parts.push(firstPart(clip, top.at));
    if (endOf(clip) > endOf(top)) {
      const right = secondPart(clip, endOf(top) - clip.at, parts.length ? newId(result, track) : clip.id);
      if (parts.length) {
        // Reserve the id, in case another clip needs a new one too.
        result = build(result, [...all(result), { clip: right, track }]);
      }
      parts.push(right);
    }
    if (!parts.length) gone.add(clip.id);
    return parts.map((part) => ({ clip: part, track }));
  });
  return build(edit, clips.filter(({ clip }) => clip.with === undefined || !gone.has(clip.with)));
}

/** Moves everything from `frame` on, except voice and music, which the pictures are cut to. */
function shift(edit: EditData, frame: number, by: number, except?: string): EditData {
  if (by === 0) return edit;
  const moves = new Set(all(edit)
    .filter(({ clip, track }) => isPicture(track) && clip.id !== except && clip.at >= frame)
    .map(({ clip }) => clip.id));
  return mapClips(edit, (clip, track) => {
    const move = track === 'FX' ? (clip.with === undefined ? clip.at >= frame : moves.has(clip.with)) : moves.has(clip.id);
    return move ? { ...clip, at: Math.max(0, clip.at + by) } : clip;
  });
}

/** A sound effect belongs to the picture it starts on, and moves with it. */
function attach(edit: EditData, track: EditTrackName, clip: EditClip): EditClip {
  if (track !== 'FX') return clip;
  const { with: _old, ...free } = clip;
  const under = edit.tracks.V1.find((c) => c.at <= clip.at && clip.at < endOf(c));
  return under ? { ...free, with: under.id } : free;
}

export function moveClip(edit: EditData, id: string, at: number, track: EditTrackName): EditData {
  const { clip } = findClip(edit, id)!;
  const to = Math.max(0, at);
  const by = to - clip.at;
  const moved = build(edit, all(edit).map((entry) => {
    if (entry.clip.id === id) return { clip: attach(edit, track, { ...entry.clip, at: to }), track };
    if (entry.clip.with === id) return { ...entry, clip: { ...entry.clip, at: Math.max(0, entry.clip.at + by) } };
    return entry;
  }));
  return overwrite(moved, id);
}

/** Drags the left edge to `frame`. With `close`, the clip stays where it starts and the rest follows. */
export function trimStart(edit: EditData, id: string, frame: number, close = false): EditData {
  const { clip } = findClip(edit, id)!;
  const before = isStill(clip) ? clip.at : Math.min(clip.at, Math.floor((clip.in ?? 0) / (clip.speed ?? 1)));
  const by = Math.min(Math.max(frame - clip.at, -before), clip.len - MIN_LENGTH);
  if (by === 0) return edit;
  const cut = cutStart(clip, by);
  if (close) {
    const kept = mapClips(edit, (c) => (c.id === id ? { ...cut, at: clip.at } : c));
    return shift(kept, endOf(clip), -by, id);
  }
  return overwrite(mapClips(edit, (c) => (c.id === id ? cut : c)), id);
}

/** Drags the right edge to `frame`. `source` is the length of the file, when there is one. */
export function trimEnd(edit: EditData, id: string, frame: number, close = false, source = Infinity): EditData {
  const { clip } = findClip(edit, id)!;
  const longest = Math.max(MIN_LENGTH, Math.floor((source - (clip.in ?? 0)) / (clip.speed ?? 1)));
  const end = clip.at + Math.min(Math.max(frame - clip.at, MIN_LENGTH), longest);
  if (end === endOf(clip)) return edit;
  const cut = mapClips(edit, (c) => (c.id === id ? cutEnd(c, end) : c));
  return close ? shift(cut, endOf(clip), end - endOf(clip), id) : overwrite(cut, id);
}

/** Cuts a clip in two. The right part gets a new id, and the sounds that lie on it. */
export function splitClip(edit: EditData, id: string, frame: number): EditData {
  const found = findClip(edit, id);
  if (!found || frame <= found.clip.at || frame >= endOf(found.clip)) return edit;
  const { clip, track } = found;
  const right = secondPart(clip, frame - clip.at, newId(edit, track));
  return build(edit, all(edit).flatMap((entry) => {
    if (entry.clip.id === id) return [{ clip: firstPart(clip, frame), track }, { clip: right, track }];
    if (entry.clip.with === id && entry.clip.at >= frame) return [{ ...entry, clip: { ...entry.clip, with: right.id } }];
    return [entry];
  }));
}

/** Removes a clip and the sounds that belong to it. With `close`, the rest moves up. */
export function removeClip(edit: EditData, id: string, close = false): EditData {
  const found = findClip(edit, id);
  if (!found) return edit;
  const { clip, track } = found;
  const rest = build(edit, all(edit).filter((entry) => entry.clip.id !== id && entry.clip.with !== id));
  return close && isPicture(track) ? shift(rest, endOf(clip), -clip.len) : rest;
}

export function addClip(edit: EditData, track: EditTrackName, clip: EditClip): EditData {
  return overwrite(build(edit, [...all(edit), { clip: attach(edit, track, clip), track }]), clip.id);
}

/** Changes settings of a clip. A setting at its default is left out of the file. */
export function changeClip(edit: EditData, id: string, change: Partial<EditClip>): EditData {
  const DEFAULTS: Partial<EditClip> = { in: 0, speed: 1, scale: 100, x: 0, y: 0, opacity: 100, volume: 100, enter: undefined, fadeIn: 0, fadeOut: 0 };
  const changed = mapClips(edit, (clip) => {
    if (clip.id !== id) return clip;
    const next = { ...clip, ...change };
    for (const key of Object.keys(DEFAULTS) as (keyof EditClip)[]) if (next[key] === DEFAULTS[key]) delete next[key];
    return next;
  });
  return change.len === undefined ? changed : overwrite(mapClips(changed, (c) => (c.id === id ? trimmed(c) : c)), id);
}

/** How many frames the clip needs to show the rest of its shot. */
export function ownLength(clip: EditClip, shotLength: number): number {
  return Math.max(1, Math.ceil((shotLength - (clip.in ?? 0)) / (clip.speed ?? 1)));
}

/** A shot grew longer than its clip: everything after it moves later, and the voice pauses at the cut. */
export function makeRoom(edit: EditData, id: string, length: number): EditData {
  const { clip } = findClip(edit, id)!;
  const cut = endOf(clip);
  const by = length - clip.len;
  let ids = edit;
  return build(edit, all(edit).flatMap(({ clip: c, track }) => {
    if (c.id === id) return [{ track, clip: { ...c, len: length } }];
    if (c.at >= cut) return [{ track, clip: { ...c, at: c.at + by } }];
    if (track === 'VO' && endOf(c) > cut) {
      const right = { ...secondPart(c, cut - c.at, newId(ids, track)), at: cut + by };
      ids = build(ids, [...all(ids), { clip: right, track }]);
      return [{ track, clip: firstPart(c, cut) }, { track, clip: right }];
    }
    return [{ track, clip: c }];
  }));
}

/** A shot grew longer than its clip: the clip stays as it is and stops following the shot. */
export function keepCut(edit: EditData, id: string): EditData {
  return mapClips(edit, (clip) => (clip.id === id ? { ...clip, trimmed: true } : clip));
}

/**
 * The nearest place for a clip of `length` frames whose start or end (0: only the start) meets one of `points`.
 * Null when nothing is within `reach`.
 */
export function snap(frame: number, points: number[], reach: number, length = 0): { frame: number; point: number } | null {
  let best: { frame: number; point: number } | null = null;
  let distance = reach;
  for (const point of points) {
    for (const offset of length ? [0, length] : [0]) {
      const d = Math.abs(point - offset - frame);
      if (d < distance) {
        distance = d;
        best = { frame: point - offset, point };
      }
    }
  }
  return best;
}
