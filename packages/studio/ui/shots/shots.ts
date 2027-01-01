import type { CompositionConfig, CompositionEntry, EditClip, EditShot, EditShots, EditTrackName } from '@rendiv/core';
import * as op from '../edit/operations';
import type { PlacedSection, PlacedWord, Selection } from '../edit/sections';

// What the Shots room knows about shots, as plain functions.

const TAKE = /\.take(\d+)$/;

/** `DayCounter.take2` is a take of `DayCounter`. */
export const baseName = (name: string): string => name.replace(TAKE, '');
export const takeNumber = (name: string): number => Number(TAKE.exec(name)?.[1] ?? 1);
export const takesOf = (name: string, names: string[]): string[] =>
  names.filter((n) => baseName(n) === baseName(name)).sort((a, b) => takeNumber(a) - takeNumber(b));

/** The file a component comes from, relative to the project. The Studio's server notes it while it serves the code. */
export function sourceOf(component: unknown): string | undefined {
  const sources = (window as unknown as { __RENDIV_SOURCES__?: WeakMap<object, string> }).__RENDIV_SOURCES__;
  return component === undefined ? undefined : sources?.get(component as object);
}

/** A shot's clip and where it is. */
export interface PlacedClip {
  placed: PlacedSection;
  clip: EditClip;
  track: EditTrackName;
  /** First frame in the whole video. */
  start: number;
}

/** All clips that show a shot, in the order they play. */
export function shotClips(sections: PlacedSection[]): PlacedClip[] {
  return sections.flatMap((placed) => (['V1', 'V2'] as const)
    .flatMap((track) => placed.edit.tracks[track].map((clip) => ({ placed, clip, track, start: placed.start + clip.at })))
    .filter(({ clip }) => clip.shot !== undefined)
    .sort((a, b) => a.start - b.start));
}

export const selectionOf = ({ placed, clip }: PlacedClip): Selection => ({ section: placed.edit.section, id: clip.id });

/** The clip to open for a shot: the one that is open already, else the one at `frame`, else the first one. */
export function clipFor(clips: PlacedClip[], name: string, open: Selection | null, frame: number): PlacedClip | undefined {
  const current = open && clips.find(({ placed, clip }) => clip.id === open.id && placed.edit.section === open.section);
  if (current && baseName(current.clip.shot!) === baseName(name)) return current;
  const same = clips.filter(({ clip }) => clip.shot === name);
  const candidates = same.length ? same : clips.filter(({ clip }) => baseName(clip.shot!) === baseName(name));
  return candidates.find(({ start, clip }) => start <= frame && frame < start + clip.len) ?? candidates[0];
}

export interface ShotRow {
  /** Name of the shot or composition. */
  id: string;
  label: string;
  /** Where it plays, when it does. */
  clip?: Selection;
  shot: EditShot;
  props?: Record<string, unknown>;
  config: CompositionConfig;
  title: string;
}

export interface ShotGroup {
  name: string;
  rows: ShotRow[];
}

const seconds = (frames: number, fps: number): string => `${(frames / fps).toFixed(1)} s`;

const compositionRow = (c: CompositionEntry): ShotRow => ({
  id: c.id,
  label: c.id,
  shot: compositionShot(c),
  config: { id: c.id, width: c.width, height: c.height, fps: c.fps, durationInFrames: c.durationInFrames, defaultProps: c.defaultProps },
  title: `${c.id}, ${c.type === 'still' ? 'still' : seconds(c.durationInFrames, c.fps)}`,
});

export const compositionShot = (c: CompositionEntry): EditShot =>
  ({ component: c.component, durationInFrames: c.durationInFrames, defaultProps: c.defaultProps });

/** The list on the left: the sections of the edit, then shots it does not use, then every other composition by folder. */
export function groupShots(
  sections: PlacedSection[], shots: EditShots, compositions: CompositionEntry[], editId: string | null, config: CompositionConfig,
): ShotGroup[] {
  const groups = new Map<string, ShotRow[]>();
  const add = (group: string, row: ShotRow) => {
    const rows = groups.get(group) ?? [];
    if (!groups.has(group)) groups.set(group, rows);
    if (!rows.some((r) => r.label === row.label)) rows.push(row);
  };
  const used = new Set<string>();
  for (const placed of sections) groups.set(placed.edit.section, []);
  for (const { placed, clip } of shotClips(sections)) {
    const shot = Object.hasOwn(shots, clip.shot!) ? shots[clip.shot!] : undefined;
    const label = baseName(clip.shot!);
    used.add(label);
    if (shot) {
      add(placed.edit.section, {
        id: clip.shot!, label, clip: { section: placed.edit.section, id: clip.id }, shot, props: clip.props, config,
        title: `${clip.shot}, ${seconds(clip.len, config.fps)}`,
      });
    }
  }
  for (const [id, shot] of Object.entries(shots)) {
    if (!used.has(baseName(id))) add('Not in the video', { id, label: baseName(id), shot, config, title: id });
  }
  const rest = compositions.filter((c) => c.id !== editId && !Object.hasOwn(shots, c.id));
  for (const c of rest) if (c.group === null) add('Compositions', compositionRow(c));
  const folders = rest.filter((c) => c.group !== null).sort((a, b) => a.group!.localeCompare(b.group!));
  for (const c of folders) add(c.group!, compositionRow(c));
  return [...groups].map(([name, rows]) => ({ name, rows }));
}

export const wordsOver = (words: PlacedWord[], from: number, to: number): string =>
  words.filter((w) => w.at >= from && w.at < to).map((w) => w.text).join(' ');

/** Where a new shot goes: over the open clip if nothing lies there yet, else at the end of the section. */
export function placeForNew(open: PlacedClip): { track: EditTrackName; at: number; len: number } {
  const { V1, V2 } = open.placed.edit.tracks;
  const { at, len } = open.clip;
  if (!V2.some((c) => c.at < at + len && op.endOf(c) > at)) return { track: 'V2', at, len };
  return { track: 'V1', at: Math.max(...[...V1, ...V2].map(op.endOf)), len: 90 };
}

export interface ShotFacts {
  name: string;
  file?: string;
  takes: string[];
  /** A composition of its own, not a shot of the edit. */
  registered: boolean;
  config: CompositionConfig;
  /** Own length in frames. */
  length: number;
  props: Record<string, unknown>;
  open?: PlacedClip;
  editFile?: string;
  words: string;
  /** Frame of the shot on screen. */
  frame: number;
}

/** What goes along with every request to the agent. */
export function describeShot({ name, file, takes, registered, config, length, props, open, editFile, words, frame }: ShotFacts): string {
  const where = open && [
    `Clip: ${open.clip.id} on track ${open.track} of section "${open.placed.edit.section}"${editFile ? ` in ${editFile}` : ''}`,
    `The clip shows ${open.clip.len} frames, from frame ${open.clip.at} of the section${open.clip.in ? `, and skips the first ${open.clip.in} frames of the shot` : ''}`,
    ...(open.clip.speed ? [`The clip plays at ${open.clip.speed}x speed`] : []),
    ...(open.clip.props ? [`Props set in the clip: ${JSON.stringify(open.clip.props)}`] : []),
  ];
  return [
    `Shot: ${name}${file ? `, in ${file}` : ''}`,
    ...(registered ? ['It is a composition: its length, size and defaultProps are set where it is registered with <Composition>, not in its file'] : []),
    ...(takes.length > 1 ? [`Takes: ${takes.join(', ')}`] : []),
    `Picture: ${config.width}x${config.height}, ${config.fps} frames per second`,
    `Own length: ${length} frames`,
    ...(Object.keys(props).length ? [`Props now: ${JSON.stringify(props)}`] : []),
    ...(where ?? []),
    ...(words ? [`Spoken over it: "${words}"`] : []),
    `On screen: frame ${frame} of the shot`,
  ].join('\n');
}

/** What a file says about its shot: the first `/** comment *\/` that belongs to something it exports. */
export function briefOf(source: string): string {
  const comment = /\/\*\*((?:(?!\*\/)[\s\S])*)\*\/\s*export\b/.exec(source)?.[1] ?? '';
  return comment.replace(/^\s*\* ?/gm, '').replace(/\s+/g, ' ').trim();
}
