import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { CompositionConfig, EditClip, EditData, EditShots, EditTrackName, EditWord } from '@rendiv/core';
import { TRANSITION_FRAMES } from './core';
import type { EditStore } from './edit-store';
import { TRACKS } from './format';
import { kindOf } from './media';
import * as op from './operations';
import { Picture } from './Picture';
import {
  placeWords, sectionAt, shotLength, timecode, totalLength,
  type PlacedSection, type PlacedWord, type Selection,
} from './sections';
import { Wave } from './Wave';

export type View = [from: number, to: number];

/** Something dragged in from the library. */
export interface LibraryItem {
  shot?: string;
  file?: string;
}

export interface TimelineHandle {
  /** The library item is over the timeline: shows where it lands. False when it is not. */
  dragOver(item: LibraryItem, x: number, y: number): boolean;
  /** Ends the drag. Returns the new clip, if there is one. */
  drop(commit: boolean): Selection | null;
}

/** The current frame, for everything that follows the playhead without drawing the room again. */
export interface Playhead {
  frame: () => number;
  playing: () => boolean;
  seek: (frame: number) => void;
  subscribe: (listener: (frame: number) => void) => () => void;
}

export interface EditTimelineProps {
  sections: PlacedSection[];
  shots: EditShots;
  config: CompositionConfig;
  store: EditStore;
  playhead: Playhead;
  selection: Selection | null;
  onSelect: (selection: Selection | null) => void;
  view: View;
  onView: (view: View) => void;
  snapping: boolean;
  closeGaps: boolean;
  durations: ReadonlyMap<string, number>;
  words: ReadonlyMap<string, EditWord[]>;
  /** Shows only this clip's track and the voice, to look at and not to cut. Other clips open with a click. */
  strip?: { section: string; id: string; track: EditTrackName };
  onOpenShot: (clip: Selection) => void;
  onSection: (section: PlacedSection) => void;
  onMessage: (text: string) => void;
  handleRef: React.RefObject<TimelineHandle | null>;
}

const RULER_STEPS = [1 / 6, 0.5, 1, 2, 5, 10, 30, 60, 120, 300];
const SNAP_PIXELS = 7;
const NAME_HEIGHT = 18;

export const EditTimeline: React.FC<EditTimelineProps> = React.memo((props) => {
  const {
    sections, shots, config, store, playhead, selection, onSelect, view, onView, snapping, closeGaps,
    durations, words, strip, onOpenShot, onSection, onMessage, handleRef,
  } = props;
  const { fps } = config;
  const isStrip = strip !== undefined;
  const lanesRef = useRef<HTMLDivElement>(null);
  const playheadRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [tall, setTall] = useState(() => window.innerHeight > 1000);
  const [snapAt, setSnapAt] = useState<number | null>(null);
  const [dropTrack, setDropTrack] = useState<EditTrackName | null>(null);
  const [draggingSound, setDraggingSound] = useState(false);

  useLayoutEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      setWidth(entry.contentRect.width);
      setTall(window.innerHeight > 1000);
    });
    observer.observe(lanesRef.current!);
    return () => observer.disconnect();
  }, []);

  const [from, to] = view;
  const px = width / (to - from);
  const total = totalLength(sections);
  /** Zoomed out so far that single clips say nothing: one block per section. */
  const far = !strip && sections.length > 1 && px * fps < 7.5;
  /** Close enough that spoken words do not run into each other. */
  const wordy = px * fps > 120;
  const placedWords = useMemo(() => placeWords(sections, words, fps), [sections, words, fps]);
  const visibleWords = wordy ? placedWords.filter((w) => w.at > from - 2 * fps && w.at < to) : [];
  /** The row for music shows when there is some, or when there may be some in a moment. */
  const hasMusic = draggingSound || sections.some((s) => s.edit.tracks.MU.length > 0);

  // Handlers that live longer than one render read the latest values from here.
  const latest = useRef({ sections, view, width, placedWords, snapping, closeGaps, durations, onView, onSelect });
  latest.current = { sections, view, width, placedWords, snapping, closeGaps, durations, onView, onSelect };

  const frameAt = useCallback((clientX: number): number => {
    const { view: [a, b] } = latest.current;
    const box = lanesRef.current!.getBoundingClientRect();
    return a + (clientX - box.left) / box.width * (b - a);
  }, []);

  // ---- playhead ----
  useLayoutEffect(() => {
    const show = (frame: number) => {
      const { view: [a, b], onView: move } = latest.current;
      const line = playheadRef.current!;
      line.style.left = `${(frame - a) / (b - a) * 100}%`;
      line.hidden = frame < a || frame > b;
      if (playhead.playing() && line.hidden && !isStrip) {
        // Turn the page when the playhead runs out of it.
        const start = Math.max(0, frame - (b - a) * 0.08);
        move([start, start + b - a]);
      }
      let spoken: Element | null = null;
      for (const word of lanesRef.current!.querySelectorAll<HTMLElement>('.word')) {
        word.classList.remove('now');
        if (Number(word.dataset.at) <= frame) spoken = word;
      }
      spoken?.classList.add('now');
    };
    show(playhead.frame());
    return playhead.subscribe(show);
  });

  // ---- wheel: move, and zoom around the pointer ----
  useEffect(() => {
    const lanes = lanesRef.current!;
    const onWheel = (e: WheelEvent) => {
      if (isStrip) return;
      e.preventDefault();
      const { view: [a, b], sections: all, onView: move, width: w } = latest.current;
      const end = totalLength(all);
      if (e.ctrlKey || e.metaKey) {
        move(zoomView([a, b], (b - a) * Math.exp(e.deltaY * 0.01), frameAt(e.clientX), end));
        return;
      }
      const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
      const start = Math.min(Math.max(a + delta / w * (b - a), 0), Math.max(0, end - (b - a) * 0.6));
      move([start, start + b - a]);
    };
    lanes.addEventListener('wheel', onWheel, { passive: false });
    return () => lanes.removeEventListener('wheel', onWheel);
  }, [frameAt, isStrip]);

  // ---- snapping ----
  const snapper = useCallback((moving: Selection | null) => {
    const { sections: all, placedWords: spoken, view: [a, b], width: w } = latest.current;
    const points = [Math.round(playhead.frame()), ...spoken.map((word) => word.at)];
    for (const { edit, start, length } of all) {
      points.push(start, start + length);
      for (const track of TRACKS) {
        if (track === 'VO' || track === 'MU') continue;
        for (const clip of edit.tracks[track]) {
          if (moving?.section === edit.section && (clip.id === moving.id || clip.with === moving.id)) continue;
          points.push(start + clip.at, start + op.endOf(clip));
        }
      }
    }
    const reach = SNAP_PIXELS * (b - a) / w;
    return (frame: number, length = 0): number => {
      const found = latest.current.snapping ? op.snap(frame, points, reach, length) : null;
      setSnapAt(found ? found.point : null);
      return Math.round(found ? found.frame : frame);
    };
  }, [playhead]);

  // ---- dragging clips and their edges ----
  const dragClip = (e: React.PointerEvent, placed: PlacedSection, clip: EditClip, track: EditTrackName, part: 'move' | 'start' | 'end') => {
    const { section } = placed.edit;
    const { start } = placed;
    const before = store.getState().edits;
    const edit = placed.edit;
    const snap = snapper({ section, id: clip.id });
    // The pointer keeps its distance to what it holds.
    const grab = frameAt(e.clientX) - start - (part === 'end' ? op.endOf(clip) : clip.at);
    let next: EditData | null = null;

    trackPointer(e, (x) => {
      const pointer = frameAt(x.clientX) - grab;
      const close = latest.current.closeGaps;
      if (part === 'move') {
        const at = snap(pointer, clip.len) - start;
        next = op.moveClip(edit, clip.id, at, op.isPicture(track) ? pictureTrackAt(x.clientY) : track);
      } else if (part === 'start') {
        next = op.trimStart(edit, clip.id, snap(pointer) - start, close);
      } else {
        const seconds = clip.file === undefined || op.isStill(clip) ? undefined : latest.current.durations.get(clip.file);
        next = op.trimEnd(edit, clip.id, snap(pointer) - start, close, seconds === undefined ? Infinity : seconds * fps);
      }
      if (!store.preview(before, next)) return false;
      if (part !== 'move' && op.isPicture(track)) {
        const now = op.findClip(next, clip.id)!.clip;
        playhead.seek(start + (part === 'start' ? now.at : op.endOf(now) - 1));
      }
      return true;
    }, (commit) => {
      setSnapAt(null);
      if (next && commit) store.change(next);
      else store.endPreview();
    });
  };

  const pictureTrackAt = (y: number): EditTrackName =>
    y < lanesRef.current!.querySelector('[data-track=V1]')!.getBoundingClientRect().top ? 'V2' : 'V1';

  const scrub = (e: React.PointerEvent) => {
    playhead.seek(Math.floor(frameAt(e.clientX)));
    trackPointer(e, (x) => { playhead.seek(Math.floor(frameAt(x.clientX))); return true; }, () => {}, 0);
  };

  // ---- dropping from the library ----
  const drop = useRef<{ before: ReturnType<EditStore['getState']>['edits']; next: EditData | null; selection: Selection | null; snap: ReturnType<typeof snapper> } | null>(null);
  handleRef.current = {
    dragOver(item, x, y) {
      const box = lanesRef.current!.getBoundingClientRect();
      const inside = x > box.left && x < box.right && y > box.top && y < box.bottom;
      drop.current ??= { before: store.getState().edits, next: null, selection: null, snap: snapper(null) };
      const state = drop.current;
      const sound = item.file !== undefined && kindOf(item.file) === 'sound';
      setDraggingSound(sound);
      if (!inside) {
        store.endPreview();
        state.next = null;
        setSnapAt(null);
        setDropTrack(null);
        return false;
      }
      const track = sound ? soundTrackAt(y) : pictureTrackAt(y);
      const placed = sectionAt(sections, frameAt(x));
      const edit = state.before.get(placed.edit.section) ?? placed.edit;
      const clip: EditClip = { id: op.newId(edit, track), ...item, at: 0, len: 0 };
      clip.len = newLength(clip, track);
      clip.at = Math.max(0, state.snap(frameAt(x), clip.len) - placed.start);
      state.next = op.addClip(edit, track, clip);
      state.selection = { section: edit.section, id: clip.id };
      setDropTrack(track);
      store.preview(state.before, state.next);
      return true;
    },
    drop(commit) {
      const state = drop.current;
      drop.current = null;
      setSnapAt(null);
      setDropTrack(null);
      setDraggingSound(false);
      if (!state?.next || !commit) {
        store.endPreview();
        return null;
      }
      store.change(state.next);
      return state.selection;
    },
  };

  const soundTrackAt = (y: number): EditTrackName => {
    for (const track of ['VO', 'FX', 'MU'] as const) {
      const lane = lanesRef.current!.querySelector(`[data-track=${track}]`)?.getBoundingClientRect();
      if (lane && y < lane.bottom + 3) return track;
    }
    return 'MU';
  };

  /** A new shot comes with its own length, a sound whole, and a video or image with three seconds to start from. */
  const newLength = (clip: EditClip, track: EditTrackName): number => {
    const seconds = clip.file === undefined ? undefined : durations.get(clip.file);
    const whole = shotLength(shots, clip) ?? (seconds === undefined ? 3 * fps : Math.max(1, Math.floor(seconds * fps)));
    return clip.shot !== undefined || !op.isPicture(track) ? whole : Math.min(whole, 3 * fps);
  };

  // ---- drawing ----
  const lanes: [EditTrackName, number][] = strip ? [[strip.track, tall ? 96 : 74], ['VO', tall ? 64 : 54]] : [
    ['V2', 40], ['V1', tall ? 100 : 70], ['VO', tall ? 64 : 44], ['FX', 14],
    ...(hasMusic ? [['MU', 28] as [EditTrackName, number]] : []),
  ];
  const step = (RULER_STEPS.find((s) => s * fps * px > 130) ?? 300) * fps;
  const marks: number[] = [];
  for (let f = Math.ceil(Math.max(0, from) / step) * step; f < Math.min(to - 50 / px, total + 1); f += step) marks.push(f);

  const isSelected = (placed: PlacedSection, clip: EditClip) =>
    selection?.id === clip.id && selection.section === placed.edit.section;

  const isOpen = (placed: PlacedSection, clip: EditClip) => clip.id === strip?.id && placed.edit.section === strip.section;

  const press = (e: React.PointerEvent, placed: PlacedSection, clip: EditClip, track: EditTrackName, part: 'move' | 'start' | 'end') => {
    if (e.button !== 0) return;
    if (strip) {
      // The clip itself is for looking around in it, like the empty space.
      if (clip.shot === undefined || isOpen(placed, clip)) return;
      e.stopPropagation();
      return onOpenShot({ section: placed.edit.section, id: clip.id });
    }
    e.stopPropagation();
    if (!isSelected(placed, clip)) onSelect({ section: placed.edit.section, id: clip.id });
    dragClip(e, placed, clip, track, part);
  };

  const drawTrack = (track: EditTrackName, height: number) => sections.flatMap((placed) => {
    if (placed.start >= to || placed.start + placed.length <= from) return [];
    return placed.edit.tracks[track].flatMap((clip) => {
      const at = placed.start + clip.at;
      if (at >= to || at + clip.len <= from) return [];
      const key = `${placed.edit.section}/${clip.id}`;
      const left = (at - from) * px;
      const w = clip.len * px;
      const common = {
        style: { left, width: w },
        title: `${nameOf(clip)}, ${(clip.len / fps).toFixed(1)} s`,
        'data-clip': key,
        onPointerDown: (e: React.PointerEvent) => press(e, placed, clip, track, 'move'),
      };
      const selected = strip ? (op.isPicture(track) && !isOpen(placed, clip) ? ' other' : '') : isSelected(placed, clip) ? ' selected' : '';
      const edges = !strip && (
        <>
          <div className="edge" onPointerDown={(e) => press(e, placed, clip, track, 'start')} />
          <div className="edge right" onPointerDown={(e) => press(e, placed, clip, track, 'end')} />
        </>
      );
      if (track === 'FX') {
        return [<div key={key} {...common} className={`sound${selected}`}><span>{nameOf(clip)}</span></div>];
      }
      if (!op.isPicture(track)) {
        const seconds = durations.get(clip.file!);
        const skip = clip.in ?? 0;
        return [
          <div key={key} {...common} className={`voice${selected}`}>
            {seconds !== undefined && (
              <Wave file={clip.file!} width={w} fadeIn={(clip.fadeIn ?? 0) / clip.len} fadeOut={(clip.fadeOut ?? 0) / clip.len} from={skip / fps / seconds} to={(skip + clip.len * (clip.speed ?? 1)) / fps / seconds} />
            )}
            {edges}
          </div>,
        ];
      }
      const own = shotLength(shots, clip);
      const needed = own === undefined ? clip.len : op.ownLength(clip, own);
      const room = Math.min(w + Math.min(left, 0), width - Math.max(left, 0));
      return [
        <div
          key={key}
          {...common}
          className={`clip${selected}`}
          onDoubleClick={() => (clip.shot === undefined ? onMessage('This is a file, so there is no shot to open.') : onOpenShot({ section: placed.edit.section, id: clip.id }))}
        >
          <ClipPictures clip={clip} shots={shots} own={own} width={w} height={height - NAME_HEIGHT} left={left} config={config} />
          {needed < clip.len && (
            <u style={{ width: `${(1 - needed / clip.len) * 100}%` }} title="The shot has ended here. Its last frame stays." />
          )}
          {clip.enter && <i style={{ width: TRANSITION_FRAMES * px }} />}
          {clip.fadeOut !== undefined && <i className="out" style={{ width: clip.fadeOut * px }} />}
          <span style={left < 0 ? { left: 7 - left } : undefined}>{labelOf(clip, room)}</span>
          {edges}
        </div>,
      ];
    });
  });

  /** Shots that grew longer than their clip, unless the clip was cut by hand. */
  const tooLong = far ? [] : sections.flatMap((placed) => placed.edit.tracks.V1.concat(placed.edit.tracks.V2).flatMap((clip) => {
    const own = shotLength(shots, clip);
    if (own === undefined || clip.trimmed) return [];
    const needed = op.ownLength(clip, own);
    const x = (placed.start + op.endOf(clip) - from) * px;
    return needed > clip.len && (!strip || isOpen(placed, clip)) && x > 0 && x < width ? [{ placed, clip, needed, x }] : [];
  }));

  return (
    <div className={`er-timeline${strip ? ' strip' : ''}`}>
      <div
        ref={lanesRef}
        className={`lanes${wordy ? ' wordy' : ''}`}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          onSelect(null);
          scrub(e);
        }}
      >
        {!strip && (
          <div className="ruler" onPointerDown={(e) => { if (e.button === 0) { e.stopPropagation(); scrub(e); } }}>
            {marks.map((f) => <i key={f} style={{ left: (f - from) * px }}>{timecode(f, fps, step % fps !== 0)}</i>)}
          </div>
        )}
        {lanes.map(([track, height]) => (
          <div key={track} className={`lane${dropTrack === track ? ' target' : ''}`} data-track={track} style={{ height }}>
            {far && track === 'V1' && sections.map((placed) => (
              <SectionBlock key={placed.edit.section} placed={placed} shots={shots} config={config} height={height} left={(placed.start - from) * px} width={placed.length * px} onOpen={onSection} />
            ))}
            {!(far && track !== 'VO' && track !== 'MU') && drawTrack(track, height)}
            {track === 'VO' && visibleWords.map((word: PlacedWord) => (
              <span key={word.key} className="word" data-at={word.at} style={{ left: (word.at - from) * px }}>{word.text}</span>
            ))}
          </div>
        ))}
        {snapAt !== null && <div className="snapline" style={{ left: (snapAt - from) * px }} />}
        <div ref={playheadRef} className="playhead" />
        {tooLong.map(({ placed, clip, needed, x }) => (
          <div
            key={`${placed.edit.section}/${clip.id}`}
            className="bubble"
            style={{ left: Math.min(Math.max(x, 170), Math.max(170, width - 170)) }}
            onPointerDown={(e) => e.stopPropagation()}
          >
            <b>{needed - clip.len} frames too long</b>
            <button
              type="button"
              onClick={() => {
                store.change(op.makeRoom(placed.edit, clip.id, needed));
                onMessage(`Everything after this shot moved ${needed - clip.len} frames later. The voice pauses at the cut.`);
              }}
            >
              Make room
            </button>
            <button type="button" onClick={() => store.change(op.keepCut(placed.edit, clip.id))}>Keep the cut</button>
          </div>
        ))}
      </div>
    </div>
  );
});

/** Follows the pointer from a press until it is released. Escape gives up. */
export function trackPointer(e: React.PointerEvent, move: (x: PointerEvent) => boolean, end: (commit: boolean) => void, slack = 4): void {
  const { clientX, clientY } = e;
  let started = slack === 0;
  const onMove = (x: PointerEvent) => {
    if (!started && Math.abs(x.clientX - clientX) + Math.abs(x.clientY - clientY) < slack) return;
    started = true;
    if (!move(x)) stop(false);
  };
  const onUp = () => stop(true);
  const onCancel = () => stop(false);
  const onKey = (x: KeyboardEvent) => {
    if (x.key !== 'Escape') return;
    x.stopPropagation();
    stop(false);
  };
  const stop = (commit: boolean) => {
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
    window.removeEventListener('pointercancel', onCancel);
    window.removeEventListener('keydown', onKey, true);
    end(commit);
  };
  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', onCancel);
  window.addEventListener('keydown', onKey, true);
}

/** Shows `length` frames, keeping `center` where it is on screen. */
export function zoomView([a, b]: View, length: number, center: number, total: number): View {
  const size = Math.min(Math.max(length, 60), Math.max(60, total * 1.02));
  const start = Math.max(0, center - (center - a) / (b - a) * size);
  return [start, start + size];
}

export const nameOf = (clip: EditClip): string => clip.shot ?? clip.file!.split('/').pop()!;

/** A name shows whole, or only its number, or not at all. */
function labelOf(clip: EditClip, width: number): string {
  const name = nameOf(clip).replace(clip.shot === undefined ? /\.\w+$/ : '', '');
  const room = width - 14;
  if (name.length * 6.6 < room) return name;
  const number = name.split('_')[0];
  return clip.shot !== undefined && number.length <= 3 && room > 14 ? number : '';
}

interface ClipPicturesProps {
  clip: EditClip;
  shots: EditShots;
  own?: number;
  width: number;
  height: number;
  left: number;
  config: CompositionConfig;
}

/** One picture per clip. A very wide clip gets a few more, with space between. */
const ClipPictures: React.FC<ClipPicturesProps> = ({ clip, shots, own, width, height, left, config }) => {
  const w = Math.round(height * config.width / config.height);
  const count = height < 30 ? 1 : Math.max(1, Math.floor(width / (w * 2.2)));
  return (
    <>
      {Array.from({ length: count }, (_, i) => {
        const source = (clip.in ?? 0) + (i + 0.5) / count * clip.len * (clip.speed ?? 1);
        const frame = Math.min(Math.round(source / 10) * 10, (own ?? Infinity) - 1);
        // A clip that starts outside the view shows its picture at the edge.
        const x = Math.max(i * width / count, Math.min(-left, width - w));
        return (
          <div key={i} className="picture" style={{ left: x, width: w, height }}>
            <Picture shotName={clip.shot} shot={clip.shot === undefined ? undefined : shots[clip.shot]} props={clip.props} file={clip.file} frame={frame} width={w} config={config} />
          </div>
        );
      })}
    </>
  );
};

interface SectionBlockProps {
  placed: PlacedSection;
  shots: EditShots;
  config: CompositionConfig;
  height: number;
  left: number;
  width: number;
  onOpen: (section: PlacedSection) => void;
}

const SectionBlock: React.FC<SectionBlockProps> = ({ placed, shots, config, height, left, width, onOpen }) => {
  const { edit } = placed;
  const clips = edit.tracks.V1;
  const clip = clips[Math.min(1, clips.length - 1)];
  return (
    <div className="clip section" style={{ left, width }} title={edit.section} onPointerDown={(e) => e.stopPropagation()} onClick={() => onOpen(placed)}>
      {clip && <ClipPictures clip={clip} shots={shots} own={shotLength(shots, clip)} width={1} height={height - NAME_HEIGHT} left={0} config={config} />}
      <span>{edit.section.length * 6.4 < width - 14 ? edit.section : ''}</span>
    </div>
  );
};
