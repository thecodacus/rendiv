import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Player, type PlayerRef } from '@rendiv/player';
import {
  CompositionContext, TimelineContext,
  type CompositionConfig, type CompositionEntry, type EditInfo, type EditShot,
} from '@rendiv/core';
import { AssetBrowser, type AssetEntry } from '../AssetBrowser';
import { AssetPreview } from '../AssetPreview';
import type { EditRoomMemory } from '../edit/EditRoom';
import { EditTimeline, type Playhead, type TimelineHandle, type View } from '../edit/EditTimeline';
import { Icon } from '../edit/icons';
import { loadDuration, loadWords, useLoaded } from '../edit/media';
import * as op from '../edit/operations';
import { placeSections, placeWords, shotLength, timecode, totalLength, type PlacedSection, type Selection } from '../edit/sections';
import { pausePictures } from '../edit/shot-picture';
import { Keys, Top, type Menu } from '../edit/Top';
import { editStore, getEditInfo, useEdits } from '../edit/use-edits';
import { PositionOverlay } from '../PositionOverlay';
import { AskPanel } from './AskPanel';
import { CodePanel } from './CodePanel';
import { Layers, ownLayers, type LayerStore } from './Layers';
import { PropsPanel, type Props } from './PropsPanel';
import { ShotList } from './ShotList';
import {
  baseName, briefOf, clipFor, compositionShot, describeShot, groupShots, placeForNew, selectionOf, shotClips, sourceOf, takeNumber, takesOf, wordsOver,
  type ShotRow,
} from './shots';
import { useSource } from './source-store';
import { useAgent } from './use-agent';
import '../edit/edit-room.css';
import './shots-room.css';

export interface ShotsRoomProps {
  compositions: CompositionEntry[];
  /** The shot or composition that is open. */
  selectedId: string | null;
  onSelect: (id: string) => void;
  /** The composition that plays the edit, once it is known. */
  editId: string | null;
  /** The edit on screen, or the last one there was. */
  info?: EditInfo;
  hasEditFiles: boolean;
  onFindEdit: (id: string | null) => void;
  /** Values tried out on a shot that is not in the video. */
  inputProps: Props;
  onInputPropsChange: (props: Props) => void;
  projectName: string;
  entryPoint: string;
  memory: React.RefObject<EditRoomMemory>;
  active: boolean;
  queueCount: number;
  /** Another panel lies where the shot's panel is. */
  covered: boolean;
  layers: LayerStore;
  /** Told which composition plays by itself, if one does. Only then its layers are complete. */
  onAlone: (id: string | null) => void;
  seekRef: React.RefObject<((frame: number) => void) | null>;
  frameRef: React.RefObject<number>;
  /** Goes to the Edit room, when there is one. */
  onEdit?: () => void;
  onExport: (composition: CompositionEntry, props: Props) => void;
  onPanel: (panel: 'queue' | 'terminal') => void;
  onBackToWorkspace?: () => void;
}

type Tab = 'ask' | 'code' | 'props';
const TABS: [Tab, string][] = [['ask', 'Ask'], ['code', 'Code'], ['props', 'Props']];
const TAB = 'rendiv-studio:shot-tab';
const SPEEDS = [0.25, 0.5, 1, 2, 4];
const KEYS: [string, string][] = [
  ['Play', 'Space'], ['One frame', '← →'], ['To the start', '0'], ['Slower, faster', 'J L'], ['Move things', 'P'], ['Undo', '⌘ Z'], ['Save the code', '⌘ S'],
];
/** How long a new file has to show up in the project's list of shots. */
const PATIENCE = 5000;
const NOTHING: Props = {};
const noop = () => {};

/** A file that was just made and is not in the list of shots yet. */
interface Pending {
  name: string;
  /** Puts it to use once it is there. */
  use: () => void;
}

/** The room where one shot is looked at, asked for and changed. */
export const ShotsRoom: React.FC<ShotsRoomProps> = React.memo((props) => {
  const {
    compositions, selectedId, onSelect, editId, info, hasEditFiles, onFindEdit, inputProps, onInputPropsChange, projectName, entryPoint, memory,
    active, queueCount, covered, layers, onAlone, seekRef, frameRef, onEdit, onExport, onPanel, onBackToWorkspace,
  } = props;
  const { files: editFiles, problem } = useEdits();
  const sections = useMemo(() => placeSections(info?.sections ?? []), [info?.sections]);
  const video = info && compositions.find((c) => c.id === editId);
  const shots = useMemo(() => info?.shots ?? {}, [info?.shots]);
  const total = totalLength(sections);

  // ---- which shot, and which clip of it ----
  const [open, setOpen] = useState<Selection | null>(memory.current.open ?? null);
  const clips = useMemo(() => shotClips(sections), [sections]);
  const here = useMemo(
    () => (selectedId === null ? undefined : clipFor(clips, selectedId, memory.current.open ?? open, memory.current.frame)),
    [clips, selectedId, open, memory],
  );
  const id = here?.clip.shot ?? selectedId ?? '';
  const base = baseName(id);
  const clipKey = here && `${here.placed.edit.section}/${here.clip.id}`;
  useLayoutEffect(() => {
    memory.current.open = here ? selectionOf(here) : null;
    // The clip got another take, here or by undo.
    if (id && id !== selectedId) onSelect(id);
  });

  const composition = compositions.find((c) => c.id === id);
  const isShot = Object.hasOwn(shots, id);
  const shot = useMemo<EditShot | undefined>(
    () => (isShot ? shots[id] : composition && compositionShot(composition)),
    [isShot, shots, id, composition],
  );
  const size = isShot ? video : composition;
  const width = size?.width ?? 1920;
  const height = size?.height ?? 1080;
  const fps = size?.fps ?? 30;
  const defaults = shot?.defaultProps ?? NOTHING;
  const own = here ? here.clip.props ?? NOTHING : inputProps;
  const ownKey = JSON.stringify(own);
  const shotProps = useMemo(() => ({ ...defaults, ...own }), [defaults, ownKey]);
  const length = shot ? Math.max(1, Math.round(shotLength({ [id]: shot }, { shot: id, props: shotProps })!)) : 1;
  const config = useMemo<CompositionConfig>(
    () => ({ id, width, height, fps, durationInFrames: length, defaultProps: {} }),
    [id, width, height, fps, length],
  );
  const listConfig = useMemo<CompositionConfig>(
    () => ({ id: editId ?? '', width: video?.width ?? 1920, height: video?.height ?? 1080, fps: video?.fps ?? 30, durationInFrames: total, defaultProps: {} }),
    [editId, video?.width, video?.height, video?.fps, total],
  );
  const groups = useMemo(() => groupShots(sections, shots, compositions, editId, listConfig), [sections, shots, compositions, editId, listConfig]);
  const group = here ? here.placed.edit.section : groups.find((g) => g.rows.some((row) => row.id === id || (isShot && row.label === base)))?.name;
  const takes = useMemo(() => (isShot ? takesOf(id, Object.keys(shots)) : []), [isShot, id, shots]);
  const file = sourceOf(shot?.component);
  const source = useSource(file);

  // ---- what is on screen: the shot at its place in the video, or by itself ----
  const [byItself, setByItself] = useState(false);
  const [showLayers, setShowLayers] = useState(false);
  const [moving, setMoving] = useState(false);
  const layersOpen = showLayers || !here;
  const inPlace = here !== undefined && !byItself && !showLayers && !moving && video !== undefined;
  const { at = 0, len = length, in: skip = 0, speed = 1 } = here?.clip ?? {};
  const start = here ? here.placed.start + at : 0;
  const first = inPlace ? start : 0;
  const last = inPlace ? start + len - 1 : length - 1;
  /** Turns a frame of the video into one of the shot, and back. */
  const toShot = (frame: number) => Math.min(Math.max(Math.round((frame - start) * speed) + skip, 0), length - 1);
  const toVideo = (frame: number) => Math.min(Math.max(start + Math.round((frame - skip) / speed), start), start + len - 1);

  const playerId = inPlace ? editId! : id;
  const [attempt, setAttempt] = useState(0);
  const playerKey = `${inPlace ? 'video' : `shot ${base}`} ${attempt}`;
  useLayoutEffect(() => {
    onAlone(inPlace || !shot ? null : id);
    return () => onAlone(null);
  }, [inPlace, id, shot, onAlone]);

  // ---- player ----
  const player = useRef<PlayerRef>(null);
  const time = useRef<HTMLElement>(null);
  const listeners = useRef(new Set<(frame: number) => void>());
  const now = useRef({ first, last, inPlace, here, toShot, toVideo });
  now.current = { first, last, inPlace, here, toShot, toVideo };
  const [playing, setPlaying] = useState(false);
  const [rate, setRate] = useState(1);

  const playhead = useMemo<Playhead>(() => ({
    frame: () => player.current?.getCurrentFrame() ?? 0,
    playing: () => player.current?.isPlaying() ?? false,
    seek: (frame) => player.current?.seekTo(Math.min(Math.max(frame, now.current.first), now.current.last)),
    subscribe: (listener) => {
      listeners.current.add(listener);
      return () => { listeners.current.delete(listener); };
    },
  }), []);
  useEffect(() => {
    seekRef.current = (frame) => player.current?.seekTo(frame);
    return () => { seekRef.current = null; };
  }, [seekRef]);

  const follow = useCallback((frame: number) => {
    const n = now.current;
    if (time.current) time.current.textContent = timecode(frame - n.first, fps);
    frameRef.current = frame;
    if (n.here) memory.current.frame = n.inPlace ? frame : n.toVideo(frame);
  }, [fps, memory, frameRef]);

  // Another player starts where this shot was, not at its beginning.
  useEffect(() => {
    const current = player.current;
    if (!current) return;
    const onFrame = ({ frame }: { frame: number }) => {
      follow(frame);
      listeners.current.forEach((listener) => listener(frame));
    };
    const onPlay = () => { setPlaying(true); pausePictures(true); };
    const onPause = () => { setPlaying(false); pausePictures(false); };
    current.addEventListener('frameupdate', onFrame);
    current.addEventListener('play', onPlay);
    current.addEventListener('pause', onPause);
    setPlaying(current.isPlaying());
    return () => {
      current.removeEventListener('frameupdate', onFrame);
      current.removeEventListener('play', onPlay);
      current.removeEventListener('pause', onPause);
      pausePictures(false);
    };
  }, [playerKey, shot !== undefined, follow]);

  // A shot opens at the frame the video is on, if that lies in it. Else at its start.
  useEffect(() => {
    const { here: clip, inPlace: placed, toShot: map } = now.current;
    if (!clip) {
      player.current?.seekTo(0);
      return follow(0);
    }
    const wanted = memory.current.frame;
    const frame = wanted >= clip.start && wanted < clip.start + clip.clip.len ? wanted : clip.start;
    memory.current.frame = frame;
    const target = placed ? frame : map(frame);
    player.current?.seekTo(target);
    follow(target);
  }, [playerKey, clipKey, base, memory, follow]);

  // The same shot got shorter, or its clip moved.
  const opened = useRef('');
  useEffect(() => {
    const what = `${playerKey} ${clipKey} ${base}`;
    if (opened.current === what) {
      const frame = Math.min(Math.max(playhead.frame(), first), last);
      playhead.seek(frame);
      follow(frame);
    }
    opened.current = what;
  }, [playerKey, clipKey, base, first, last, playhead, follow]);

  const togglePlay = () => {
    if (playhead.playing()) return player.current!.pause();
    if (playhead.frame() >= last) playhead.seek(first);
    player.current?.play();
  };
  const goTo = (frame: number) => {
    player.current?.pause();
    playhead.seek(frame);
  };
  const faster = (by: 1 | -1) => {
    const next = SPEEDS[SPEEDS.indexOf(rate) + by];
    if (next !== undefined) setRate(next);
    else if (by < 0) player.current?.pause();
    if (by > 0) player.current?.play();
  };

  const space = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ width: 0, height: 0 });
  const [asset, setAsset] = useState<AssetEntry | null>(null);
  useLayoutEffect(() => {
    if (!space.current) return;
    const observer = new ResizeObserver(([{ contentRect }]) => setBox({ width: contentRect.width, height: contentRect.height }));
    observer.observe(space.current);
    return () => observer.disconnect();
  }, [asset]);
  const pictureWidth = Math.floor(Math.min(box.width, box.height * width / height));

  const playerProps = useMemo(
    () => (inPlace ? { ...video!.defaultProps } : { ...shotProps }),
    // A new object also makes the picture take over what was adjusted in the layers.
    [inPlace, video?.defaultProps, shotProps, layers.overrides],
  );
  const component = inPlace ? video.component : shot?.component;
  const playerFps = inPlace ? video.fps : fps;
  const Broken = useMemo<React.FC<{ error: Error }>>(() => ({ error }) => {
    useEffect(() => {
      const again = () => setAttempt((n) => n + 1);
      document.addEventListener('rendiv:edit-retry', again);
      return () => document.removeEventListener('rendiv:edit-retry', again);
    }, []);
    return <div className="sr-broken" role="alert"><b>This shot has an error</b><p>{error.message}</p></div>;
  }, []);
  const picture = useMemo(() => component && (
    <Player
      key={playerKey}
      ref={player}
      component={component as React.ComponentType<Record<string, unknown>>}
      compositionId={playerId}
      durationInFrames={inPlace ? total : length}
      inFrame={first}
      outFrame={last}
      loop
      fps={playerFps}
      compositionWidth={width}
      compositionHeight={height}
      inputProps={playerProps}
      playbackRate={rate}
      errorFallback={Broken}
      style={{ width: pictureWidth, outline: 'none' }}
    />
  ), [playerKey, component, playerId, inPlace, total, length, first, last, playerFps, width, height, playerProps, rate, Broken, pictureWidth]);

  // ---- the strip ----
  /** It counts in frames of the video, also while the shot plays by itself. */
  const stripHead = useMemo<Playhead>(() => (inPlace ? playhead : {
    playing: playhead.playing,
    frame: () => now.current.toVideo(playhead.frame()),
    seek: (frame) => playhead.seek(now.current.toShot(frame)),
    subscribe: (listener) => playhead.subscribe((frame) => listener(now.current.toVideo(frame))),
  }), [playhead, inPlace]);
  const { past, future } = useEdits();
  // Stays as it is while a value is dragged.
  const view = useMemo<View>(() => {
    const room = Math.max(fps, len * 0.3);
    return [start - room, start + len + room];
  }, [clipKey, past, future, start, len, fps]);
  const strip = useMemo(
    () => here && { section: here.placed.edit.section, id: here.clip.id, track: here.track },
    [clipKey, here?.track],
  );
  const voices = useMemo(() => sections.flatMap((s) => s.edit.tracks.VO), [sections]);
  const durations = useLoaded(loadDuration, voices.flatMap((c) => (c.file === undefined ? [] : [c.file])));
  const wordFiles = useLoaded(loadWords, voices.flatMap((c) => c.words ?? []));
  const words = useMemo(() => placeWords(sections, wordFiles, fps), [sections, wordFiles, fps]);
  const covers = here ? wordsOver(words, start, start + len) : '';
  const handle = useRef<TimelineHandle>(null);

  // ---- messages and menus ----
  const [menu, setMenu] = useState<Menu>(null);
  const [message, setMessage] = useState<string | null>(null);
  const say = useCallback((text: string) => setMessage(text), []);
  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(() => setMessage(null), 6000);
    return () => clearTimeout(timer);
  }, [message]);
  const [files, setFiles] = useState(false);
  const [tab, setTab] = useState<Tab>(() => (localStorage.getItem(TAB) as Tab | null) ?? 'ask');
  const pickTab = (next: Tab) => {
    setTab(next);
    localStorage.setItem(TAB, next);
  };

  // ---- opening ----
  const openClip = useCallback((clip: Selection) => {
    const found = shotClips(sections).find(({ placed, clip: c }) => placed.edit.section === clip.section && c.id === clip.id);
    if (!found) return;
    memory.current.open = clip;
    setOpen(clip);
    onSelect(found.clip.shot!);
  }, [sections, memory, onSelect]);
  const openRow = useCallback((row: ShotRow) => {
    setAsset(null);
    if (row.clip) return openClip(row.clip);
    memory.current.open = null;
    setOpen(null);
    onSelect(row.id);
  }, [openClip, memory, onSelect]);
  const openSection = (placed: PlacedSection) => {
    setMenu(null);
    const clip = clips.find((c) => c.placed.edit.section === placed.edit.section);
    if (clip) openClip(selectionOf(clip));
    else say(`${placed.edit.section} has no shots.`);
  };
  const toEdit = () => {
    if (here) {
      memory.current.selection = selectionOf(here);
      const { view: seen } = memory.current;
      if (seen && (start > seen[1] || start + len < seen[0])) memory.current.view = undefined;
    }
    onEdit!();
  };

  // ---- takes and new shots ----
  const [pending, setPending] = useState<Pending | null>(null);
  useEffect(() => {
    if (!pending) return;
    if (Object.hasOwn(shots, pending.name)) {
      setPending(null);
      pending.use();
      return;
    }
    const timer = setTimeout(() => {
      setPending(null);
      say(`${pending.name}.tsx is there, but your list of shots does not have it. Add it to the list, or let shotsFrom make the list.`);
    }, PATIENCE);
    return () => clearTimeout(timer);
  }, [pending, shots, say]);

  const showTake = (take: string) => {
    if (here) editStore.change(op.changeClip(editStore.getState().edits.get(here.placed.edit.section) ?? here.placed.edit, here.clip.id, { shot: take }));
    else onSelect(take);
  };
  const latestTake = useRef(showTake);
  latestTake.current = showTake;
  const make = async (body: object): Promise<string> => {
    const response = await fetch('/__rendiv_api__/shots', { method: 'PUT', body: JSON.stringify(body) });
    const answer = await response.json() as { name: string; error?: string };
    if (!response.ok) throw new Error(answer.error);
    return answer.name;
  };
  const newTake = () => {
    make({ file }).then((name) => setPending({ name, use: () => latestTake.current(name) }), (error: Error) => say(error.message));
  };
  const folder = file && isShot ? file : Object.values(shots).map((s) => sourceOf(s.component)).find((f) => f !== undefined);
  const newShot = async (name: string): Promise<string | null> => {
    const anchor = here ?? clips[0];
    const place = anchor && placeForNew(anchor);
    const section = anchor?.placed.edit.section;
    const from = anchor && place ? anchor.placed.start + place.at : 0;
    // What follows the section moves away when the shot goes to its end, so only the section's own words count.
    const spoken = words.filter((word) => word.key.startsWith(`${section}/`));
    try {
      await make({ file: folder, name, length: place?.len ?? 90, words: place ? wordsOver(spoken, from, from + place.len) : '' });
    } catch (error) {
      return (error as Error).message;
    }
    setPending({
      name,
      use: () => {
        const edit = section === undefined ? undefined : editStore.getState().edits.get(section);
        if (!edit || !place) return onSelect(name);
        const clip = { id: op.newId(edit, place.track), shot: name, at: place.at, len: place.len };
        editStore.change(op.addClip(edit, place.track, clip));
        memory.current.open = { section: edit.section, id: clip.id };
        setOpen(memory.current.open);
        onSelect(name);
      },
    });
    return null;
  };

  // The agent made a new take: it shows right away, and the one before is a click or an undo away.
  const { busy } = useAgent();
  const watched = useRef<{ base: string; takes: string[] } | null>(null);
  useEffect(() => {
    if (busy === base && watched.current?.base !== base) watched.current = { base, takes };
    if (watched.current?.base !== base) return;
    const fresh = takes.filter((take) => !watched.current!.takes.includes(take) && take !== pending?.name);
    if (!fresh.length) return;
    watched.current.takes = takes;
    latestTake.current(fresh.at(-1)!);
  }, [busy, base, takes, pending]);

  // ---- props ----
  const dragFrom = useRef<ReturnType<typeof editStore.getState>['edits'] | null>(null);
  const setProps = (next: Props, done: boolean) => {
    if (!here) return onInputPropsChange(next);
    const { section } = here.placed.edit;
    const from = dragFrom.current ?? editStore.getState().edits;
    const edit = from.get(section);
    const before = edit && op.findClip(edit, here.clip.id)?.clip;
    if (!edit || !before) return;
    const same = JSON.stringify(before.props ?? {}) === JSON.stringify(next);
    const changed = same ? edit : op.changeClip(edit, before.id, { props: Object.keys(next).length ? next : undefined });
    if (done) {
      dragFrom.current = null;
      if (same) editStore.endPreview();
      else editStore.change(changed);
      return;
    }
    dragFrom.current = from;
    if (!editStore.preview(from, changed)) dragFrom.current = null;
  };

  const context = () => describeShot({
    name: id, file, takes, registered: !isShot, config, length, props: shotProps, open: here,
    editFile: here && editFiles.get(here.placed.edit.section), words: covers, frame: inPlace ? toShot(playhead.frame()) : playhead.frame(),
  });

  // ---- keyboard ----
  const onKey = useRef<(e: KeyboardEvent) => void>(noop);
  onKey.current = (e) => {
    const target = e.target as HTMLElement;
    if (!active || /^(TEXTAREA|SELECT)$/.test(target.tagName)) return;
    if (target.tagName === 'INPUT' && !((e.metaKey || e.ctrlKey) && /^(range|color|checkbox)$/.test((target as HTMLInputElement).type))) return;
    if (target.tagName === 'BUTTON' && (e.key === 'Enter' || e.key === ' ')) return;
    const step = (by: number) => goTo(Math.floor(playhead.frame()) + by * (e.shiftKey ? 10 : 1));
    const actions: Record<string, () => void> = e.metaKey || e.ctrlKey
      ? { z: () => (e.shiftKey ? editStore.redo() : editStore.undo()) }
      : {
        ' ': togglePlay,
        k: togglePlay,
        arrowleft: () => step(-1),
        arrowright: () => step(1),
        0: () => playhead.seek(first),
        home: () => goTo(first),
        end: () => goTo(last),
        j: () => faster(-1),
        l: () => faster(1),
        p: () => setMoving(!moving),
        escape: () => { if (menu) setMenu(null); else if (asset) setAsset(null); else if (files) setFiles(false); else setMoving(false); },
      };
    const action = actions[e.key.toLowerCase()];
    if (!action || e.altKey || asset && e.key !== 'Escape') return;
    e.preventDefault();
    e.stopPropagation();
    action();
  };
  useEffect(() => {
    const listener = (e: KeyboardEvent) => onKey.current(e);
    window.addEventListener('keydown', listener, true);
    return () => window.removeEventListener('keydown', listener, true);
  }, []);

  const copyCommand = () => {
    const target = composition ?? video;
    if (!target) return;
    void navigator.clipboard.writeText(`rendiv render ${entryPoint} ${target.id} out/${target.id}.mp4`).then(() => say('Copied.'));
  };
  const act = (action: () => void) => () => { setMenu(null); action(); };
  const exported = here && video ? video : composition ?? video;
  const entries = useMemo(() => ownLayers(layers.entries, editId), [layers.entries, editId]);

  return (
    <div
      className={`shots-room${covered ? ' covered' : ''}`}
      onMouseDown={(e) => {
        const target = e.target as HTMLElement;
        if (target.closest('input, textarea, pre, .log, .sr-files')) return;
        const field = document.activeElement as HTMLElement | null;
        // A button leaves the caret in the code, but the keys go back to the room after a search.
        if (target.closest('button')) e.preventDefault();
        if (!target.closest('button') || field?.tagName === 'INPUT') field?.blur();
      }}
      onPointerDown={(e) => {
        if (menu && !(e.target as HTMLElement).closest('.er-menu, [aria-haspopup]')) setMenu(null);
      }}
    >
      <Top
        projectName={projectName}
        onBackToWorkspace={onBackToWorkspace}
        section={here?.placed.edit.section}
        sections={sections}
        total={total}
        fps={listConfig.fps}
        onSection={openSection}
        onWholeVideo={act(() => { memory.current.view = [0, Math.max(60, total * 1.005)]; onEdit?.(); })}
        room={onEdit && 'shots'}
        onRoom={toEdit}
        menu={menu}
        onMenu={setMenu}
        onExport={() => { if (exported) onExport(exported, exported === composition ? shotProps : {}); }}
      >
        {here && <button type="button" role="menuitemcheckbox" aria-checked={byItself} onClick={() => setByItself(!byItself)}>The shot by itself<span>{byItself ? 'On' : 'Off'}</span></button>}
        {here && <button type="button" role="menuitemcheckbox" aria-checked={showLayers} onClick={() => setShowLayers(!showLayers)}>Layers<span>{showLayers ? 'On' : 'Off'}</span></button>}
        <button type="button" role="menuitemcheckbox" aria-checked={moving} onClick={() => setMoving(!moving)}>Move things in the picture<span>{moving ? 'On' : 'Off'}</span></button>
        <div className="speeds" role="group" aria-label="Speed">
          Speed<span>{SPEEDS.map((s) => <button key={s} type="button" aria-pressed={s === rate} onClick={() => setRate(s)}>{s}x</button>)}</span>
        </div>
        <button type="button" role="menuitem" onClick={act(() => { setFiles(true); })}>Files</button>
        <button type="button" role="menuitem" onClick={act(() => onPanel('queue'))}>Render queue{queueCount > 0 && <span>{queueCount} running</span>}</button>
        <button type="button" role="menuitem" onClick={act(() => onPanel('terminal'))}>Terminal</button>
        {here && composition && <button type="button" role="menuitem" onClick={act(() => onExport(composition, shotProps))}>Export only this shot</button>}
        <button type="button" role="menuitem" onClick={act(copyCommand)}>Copy render command</button>
        <Keys keys={KEYS} />
        {shot && <dl>{([['Size', `${width} × ${height}`], ['Frames per second', String(fps)], ['Length', `${length} frames, ${(length / fps).toFixed(1)} s`]] as const).map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>}
      </Top>

      {files ? (
        <div className="sr-list sr-files">
          <div className="head"><b>Files</b><span className="space" /><button type="button" className="icon" aria-label="Close" title="Back to the shots" onClick={() => { setFiles(false); setAsset(null); }}><Icon name="close" /></button></div>
          <AssetBrowser selectedAssetPath={asset?.path ?? null} onSelect={setAsset} />
        </div>
      ) : (
        <ShotList groups={groups} current={isShot ? base : id} currentGroup={group} onOpen={openRow} onNew={folder === undefined ? undefined : newShot} />
      )}

      <div className="er-view">
        {asset ? <AssetPreview asset={asset} onClose={() => setAsset(null)} /> : (
          <div ref={space} className="space">
            <div className="picture-reset" style={{ width: pictureWidth, height: pictureWidth * height / width, position: 'relative' }}>
              {picture}
              {moving && !inPlace && shot && (
                <PositionOverlay
                  width={pictureWidth} height={pictureWidth * height / width} compositionWidth={width} compositionHeight={height}
                  playhead={playhead} timelineEntries={entries} overrides={layers.overrides} onOverrideChange={layers.onChange} onPositionReset={layers.onPositionReset}
                />
              )}
            </div>
            {!shot && <div className="er-empty">{info || !hasEditFiles && compositions.length ? `There is no shot named ${id}.` : 'Loading'}</div>}
          </div>
        )}
      </div>

      <div className="er-bar">
        <div />
        <div>
          <button type="button" className="icon" aria-label="To the start" title="To the start (0)" onClick={() => goTo(first)}><Icon name="back" /></button>
          <button type="button" className="icon play" aria-label={playing ? 'Pause' : 'Play'} title="Play (Space)" onClick={togglePlay}><Icon name={playing ? 'pause' : 'play'} /></button>
          <button type="button" className="icon" aria-label="To the end" title="To the end" onClick={() => goTo(last)}><Icon name="next" /></button>
          <div className="time"><b ref={time} /> <span>{timecode(last - first + 1, fps)}</span></div>
          {rate !== 1 && <span className="rate">{rate}x</span>}
        </div>
        <div />
      </div>

      {layersOpen
        ? <Layers name={id} length={length} fps={fps} playhead={playhead} entries={entries} layers={layers} />
        : (
          <EditTimeline
            sections={sections} shots={shots} config={listConfig} store={editStore} playhead={stripHead} strip={strip}
            selection={null} onSelect={noop} view={view} onView={noop} snapping={false} closeGaps={false}
            durations={durations} words={wordFiles} onOpenShot={openClip} onSection={noop} onMessage={say} handleRef={handle}
          />
        )}

      {!covered && (
        <div className="sr-panel">
          <div className="head">
            <b title={file}>{isShot ? base : id}</b>
            <span className="space" />
            {isShot && (
              <div className="takes" role="group" aria-label="Takes">
                {takes.length > 1 && takes.map((take) => <button key={take} type="button" aria-pressed={take === id} title={`${take}.tsx`} onClick={() => { if (take !== id) showTake(take); }}>Take {takeNumber(take)}</button>)}
                {file !== undefined && <button type="button" className="icon" aria-label="New take" title="New take, as a copy of this one" disabled={pending !== null} onClick={newTake}><Icon name="add" /></button>}
              </div>
            )}
          </div>
          <div className="tabs" role="tablist">
            {TABS.map(([key, name]) => <button key={key} type="button" role="tab" aria-selected={tab === key} onClick={() => pickTab(key)}>{name}</button>)}
          </div>
          {shot && tab === 'ask' && <AskPanel key={base} shot={isShot ? base : id} brief={source ? briefOf(source.text) : covers && `Covers “${covers}”.`} takes={isShot} context={context} />}
          {shot && tab === 'code' && <CodePanel key={file} file={file} source={source} />}
          {shot && tab === 'props' && <PropsPanel key={clipKey ?? id} defaults={defaults} own={own} saved={here !== undefined} onChange={setProps} />}
        </div>
      )}

      {hasEditFiles && !inPlace && <EditProbe compositions={compositions} editId={editId} onFind={onFindEdit} />}
      {(problem ?? message) && <div className="er-message" role={problem ? 'alert' : 'status'}>{problem ?? message}</div>}
    </div>
  );
});

const PAUSED = { current: false };

/**
 * Keeps the edit known while no `<Edit>` is on screen: it stays mounted out of sight, long after its last clip, where it
 * draws nothing. Also finds out which composition has it, by trying one after the other.
 */
const EditProbe: React.FC<{ compositions: CompositionEntry[]; editId: string | null; onFind: (id: string | null) => void }> = ({ compositions, editId, onFind }) => {
  const [tried, setTried] = useState(0);
  const known = compositions.find((c) => c.id === editId);
  const composition = known ?? compositions[tried];
  useLayoutEffect(() => {
    if (known || !compositions.length) return;
    if (!composition) onFind(null);
    else if (getEditInfo()) onFind(composition.id);
    else setTried(tried + 1);
  }, [known, composition, compositions.length, tried, onFind]);
  if (!composition) return null;
  const { id, component: Component, width, height, fps, durationInFrames, defaultProps } = composition;
  return (
    <div style={{ display: 'none' }}>
      <CompositionContext.Provider value={{ id, width, height, fps, durationInFrames, defaultProps }}>
        <TimelineContext.Provider value={{ frame: 1e9, playing: false, playingRef: PAUSED }}>
          <Silent key={id}><Component {...defaultProps} /></Silent>
        </TimelineContext.Provider>
      </CompositionContext.Provider>
    </div>
  );
};

class Silent extends React.Component<{ children: React.ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() { return this.state.failed ? null : this.props.children; }
}
