import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Player, type PlayerRef } from '@rendiv/player';
import type { CompositionConfig, CompositionEntry, EditShots } from '@rendiv/core';
import { ClipSettings } from './ClipSettings';
import {
  EditTimeline, zoomView,
  type LibraryItem, type Playhead, type TimelineHandle, type View,
} from './EditTimeline';
import { formatEdit } from './format';
import { Icon } from './icons';
import { Library } from './Library';
import { loadDuration, loadWords, useLoaded } from './media';
import * as op from './operations';
import { Keys, Top, type Menu } from './Top';
import { placeSections, sectionAt, timecode, totalLength, type PlacedSection, type Selection } from './sections';
import { pausePictures } from './shot-picture';
import { editStore, getEditInfo, useEditInfo, useEdits } from './use-edits';
import './edit-room.css';

/** What stays when the user looks at a shot and comes back. */
export interface EditRoomMemory {
  frame: number;
  view?: View;
  selection: Selection | null;
  library: boolean;
  settings: boolean;
  snapping: boolean;
  closeGaps: boolean;
  /** The clip whose shot is open in the Shots room. */
  open?: Selection | null;
}

const NEW: EditRoomMemory = { frame: 0, selection: null, library: false, settings: false, snapping: true, closeGaps: false };

/** A code change can reload the page. The user's place in the video survives that, as long as the tab is open. */
export function recallMemory(projectName: string): EditRoomMemory {
  const key = `rendiv-studio:edit-room:${projectName}`;
  const memory: EditRoomMemory = { ...NEW, ...JSON.parse(sessionStorage.getItem(key) ?? '{}') };
  window.addEventListener('pagehide', () => sessionStorage.setItem(key, JSON.stringify(memory)));
  return memory;
}

export interface EditRoomProps {
  composition: CompositionEntry;
  inputProps: Record<string, unknown>;
  projectName: string;
  memory: React.RefObject<EditRoomMemory>;
  /** False while a dialog lies over the room and has the keyboard. */
  active: boolean;
  queueCount: number;
  /** Goes to the Shots room, to the shot of a clip if there is one. */
  onShots?: (open?: { clip: Selection }) => void;
  onExport: () => void;
  onPanel: (panel: 'queue' | 'terminal') => void;
  onBackToWorkspace?: () => void;
  /** The composition turned out to have no edit. */
  onNoEdit: () => void;
}

const NO_SHOTS: EditShots = {};
const KEYS: [string, string][] = [
  ['Play', 'Space'], ['Split', 'S'], ['Delete', '⌫'], ['One frame', '← →'], ['Undo', '⌘ Z'], ['Open the shot', 'Enter'], ['Zoom', '⌘ scroll'],
];

/** The room where shots, video, voice and sounds are cut into a video. */
export const EditRoom: React.FC<EditRoomProps> = React.memo((props) => {
  const { composition, inputProps, projectName, memory, active, queueCount, onShots, onExport, onPanel, onBackToWorkspace, onNoEdit } = props;
  const { fps, width, height } = composition;
  const { past, files, problem } = useEdits();
  const info = useEditInfo();
  const shots = info?.shots ?? NO_SHOTS;
  const sections = useMemo(() => placeSections(info?.sections ?? []), [info?.sections]);
  const total = info ? totalLength(sections) : composition.durationInFrames;

  const [start] = useState(() => memory.current);
  const [selection, setSelection] = useState(start.selection);
  const [stayingView, setView] = useState(start.view);
  const [library, setLibrary] = useState(start.library);
  const [settings, setSettings] = useState(start.settings);
  const [snapping, setSnapping] = useState(start.snapping);
  const [closeGaps, setCloseGaps] = useState(start.closeGaps);
  const [menu, setMenu] = useState<Menu>(null);
  const [showFile, setShowFile] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const [section, setSection] = useState('');
  const view = stayingView ?? wholeSection(sections[0], total);

  useLayoutEffect(() => {
    if (!getEditInfo()) onNoEdit();
  }, [onNoEdit]);

  // The first view is the first section. After that it stays, also when the section gets longer.
  useLayoutEffect(() => {
    if (!stayingView && sections.length) setView(wholeSection(sections[0], total));
  }, [stayingView, sections, total]);

  // ---- player ----
  const player = useRef<PlayerRef>(null);
  const time = useRef<HTMLElement>(null);
  const empty = useRef<HTMLDivElement>(null);
  const listeners = useRef(new Set<(frame: number) => void>());
  const now = useRef({ sections, total });
  now.current = { sections, total };

  const playhead = useMemo<Playhead>(() => ({
    frame: () => player.current?.getCurrentFrame() ?? 0,
    playing: () => player.current?.isPlaying() ?? false,
    seek: (frame) => player.current?.seekTo(Math.max(0, frame)),
    subscribe: (listener) => {
      listeners.current.add(listener);
      return () => { listeners.current.delete(listener); };
    },
  }), []);

  /** Everything outside the timeline that follows the playhead. */
  const follow = useCallback((frame: number) => {
    memory.current.frame = frame;
    time.current!.textContent = timecode(frame, fps);
    const { sections: all } = now.current;
    if (!all.length) return;
    const here = sectionAt(all, frame);
    setSection(here.edit.section);
    const at = frame - here.start;
    empty.current!.hidden = [...here.edit.tracks.V1, ...here.edit.tracks.V2].some((c) => c.at <= at && at < op.endOf(c));
  }, [fps, memory]);

  useEffect(() => {
    const current = player.current!;
    const onFrame = ({ frame }: { frame: number }) => {
      follow(frame);
      listeners.current.forEach((listener) => listener(frame));
    };
    const onPlay = () => { setPlaying(true); pausePictures(true); };
    const onPause = () => { setPlaying(false); pausePictures(false); };
    current.addEventListener('frameupdate', onFrame);
    current.addEventListener('play', onPlay);
    current.addEventListener('pause', onPause);
    current.seekTo(memory.current.frame);
    return () => {
      current.removeEventListener('frameupdate', onFrame);
      current.removeEventListener('play', onPlay);
      current.removeEventListener('pause', onPause);
      pausePictures(false);
    };
  }, [composition.id, follow, memory]);

  useEffect(() => {
    if (playhead.frame() >= total) playhead.seek(total - 1);
    follow(playhead.frame());
  }, [total, sections, playhead, follow]);

  const togglePlay = () => {
    if (playhead.playing()) return player.current!.pause();
    if (playhead.frame() >= total - 1) playhead.seek(0);
    player.current!.play();
  };
  const goTo = (frame: number) => {
    player.current!.pause();
    playhead.seek(frame);
  };

  // ---- the picture is as large as the space allows ----
  const space = useRef<HTMLDivElement>(null);
  const [pictureWidth, setPictureWidth] = useState(0);
  useLayoutEffect(() => {
    const observer = new ResizeObserver(([{ contentRect: box }]) =>
      setPictureWidth(Math.floor(Math.min(box.width, box.height * width / height))));
    observer.observe(space.current!);
    return () => observer.disconnect();
  }, [width, height]);

  const config = useMemo<CompositionConfig>(
    () => ({ id: composition.id, width, height, fps, durationInFrames: composition.durationInFrames, defaultProps: {} }),
    [composition.id, width, height, fps],
  );
  const playerProps = useMemo(() => ({ ...composition.defaultProps, ...inputProps }), [composition.defaultProps, inputProps]);

  // The room draws itself again far more often than the video changes.
  const picture = useMemo(() => (
    <Player
      key={composition.id}
      ref={player}
      component={composition.component}
      compositionId={composition.id}
      durationInFrames={total}
      fps={fps}
      compositionWidth={width}
      compositionHeight={height}
      inputProps={playerProps}
      style={{ width: pictureWidth, outline: 'none' }}
    />
  ), [composition.id, composition.component, total, fps, width, height, playerProps, pictureWidth]);

  // ---- what belongs to the files ----
  const [touched, setTouched] = useState<string[]>([]);
  const clips = useMemo(() => sections.flatMap((s) => Object.values(s.edit.tracks).flat()), [sections]);
  const durations = useLoaded(loadDuration, [
    ...touched,
    ...clips.flatMap((c) => (c.file === undefined || op.isStill(c) ? [] : [c.file])),
  ]);
  const words = useLoaded(loadWords, clips.flatMap((c) => c.words ?? []));

  // ---- selection ----
  const selected = useMemo(() => {
    const placed = selection && sections.find((s) => s.edit.section === selection.section);
    const found = placed && op.findClip(placed.edit, selection.id);
    return placed && found ? { placed, edit: placed.edit, ...found } : null;
  }, [selection, sections]);
  const source = selected?.clip.file !== undefined && !op.isStill(selected.clip) && durations.has(selected.clip.file)
    ? Math.floor(durations.get(selected.clip.file)! * fps)
    : Infinity;

  useEffect(() => {
    Object.assign(memory.current, { selection, view: stayingView, library, settings, snapping, closeGaps });
  }, [memory, selection, stayingView, library, settings, snapping, closeGaps]);

  // ---- messages ----
  const say = useCallback((text: string) => setMessage(text), []);
  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(() => setMessage(null), 4200);
    return () => clearTimeout(timer);
  }, [message]);

  // ---- actions ----
  const change = editStore.change.bind(editStore);
  const split = () => {
    const frame = Math.floor(playhead.frame());
    const inside = (placed: PlacedSection, clip: { at: number; len: number }) =>
      frame > placed.start + clip.at && frame < placed.start + clip.at + clip.len;
    if (selected && selected.track !== 'FX' && inside(selected.placed, selected.clip)) {
      return change(op.splitClip(selected.edit, selected.clip.id, frame - selected.placed.start));
    }
    const placed = sectionAt(sections, frame);
    const clip = placed.edit.tracks.V1.find((c) => inside(placed, c));
    if (clip) change(op.splitClip(placed.edit, clip.id, frame - placed.start));
  };
  const remove = () => {
    if (selected) change(op.removeClip(selected.edit, selected.clip.id, closeGaps));
  };
  const captions = sections.every(({ edit }) => edit.captions);
  const toggleCaptions = () => change(...sections.map(({ edit: { captions: _, ...edit } }) => (captions ? edit : { ...edit, captions: true })));
  const openShot = useCallback((clip: Selection) => onShots?.({ clip }), [onShots]);
  const canOpen = onShots && selected?.clip.shot !== undefined;
  const cut = (direction: 1 | -1) => {
    const cuts = sections.flatMap((s) => s.edit.tracks.V1.map((c) => s.start + c.at));
    const frame = playhead.frame();
    goTo(direction < 0 ? cuts.filter((c) => c < frame).at(-1) ?? 0 : cuts.find((c) => c > frame) ?? total - 1);
  };
  const zoom = (length: number) => {
    const center = Math.min(Math.max(playhead.frame(), view[0]), view[1]);
    setView(zoomView(view, length, center, total));
  };
  const goSection = useCallback((placed: PlacedSection) => {
    setMenu(null);
    setSelection(null);
    playhead.seek(placed.start);
    setView(wholeSection(placed, 0));
  }, [playhead]);

  // ---- library ----
  const timeline = useRef<TimelineHandle>(null);
  const touch = useCallback(({ file }: LibraryItem) => {
    if (file !== undefined && !op.isStill({ id: '', file, at: 0, len: 0 })) setTouched((t) => (t.includes(file) ? t : [...t, file]));
  }, []);
  const drag = useCallback((item: LibraryItem, x: number, y: number) => { timeline.current!.dragOver(item, x, y); }, []);
  const drop = useCallback((commit: boolean) => {
    const added = timeline.current!.drop(commit);
    if (added) setSelection(added);
  }, []);
  const pick = useCallback((item: LibraryItem) => {
    for (const { edit, start: at } of now.current.sections) {
      const clip = Object.values(edit.tracks).flat().find((c) => (item.shot === undefined ? c.file === item.file : c.shot === item.shot));
      if (!clip) continue;
      setSelection({ section: edit.section, id: clip.id });
      playhead.seek(at + clip.at);
      return;
    }
    say('Drag it onto the timeline.');
  }, [playhead, say]);
  const closeLibrary = useCallback(() => setLibrary(false), []);

  // ---- keyboard ----
  const onKey = useRef<(e: KeyboardEvent) => void>(() => {});
  onKey.current = (e) => {
    const target = e.target as HTMLElement;
    if (!active || /^(TEXTAREA|SELECT)$/.test(target.tagName)) return;
    if (target.tagName === 'INPUT' && (target as HTMLInputElement).type !== 'range') return;
    // A button reached with Tab keeps its own keys.
    if (target.tagName === 'BUTTON' && (e.key === 'Enter' || e.key === ' ')) return;
    const by = e.shiftKey ? 10 : 1;
    const frame = Math.floor(playhead.frame());
    const step = (frames: number) => goTo(Math.min(frame + frames, total - 1));
    const actions: Record<string, () => void> = e.metaKey || e.ctrlKey
      ? { z: () => (e.shiftKey ? editStore.redo() : editStore.undo()) }
      : {
        ' ': togglePlay,
        s: split,
        delete: remove,
        backspace: remove,
        arrowleft: () => step(-by),
        arrowright: () => step(by),
        home: () => goTo(0),
        end: () => goTo(total - 1),
        enter: () => { if (canOpen) openShot(selection!); },
        escape: () => { if (menu) setMenu(null); else if (showFile) setShowFile(false); else setSelection(null); },
      };
    const action = actions[e.key.toLowerCase()];
    if (!action || e.altKey) return;
    e.preventDefault();
    e.stopPropagation();
    action();
  };
  useEffect(() => {
    // Before the player and the rest of the Studio, which have keys of their own.
    const listener = (e: KeyboardEvent) => onKey.current(e);
    window.addEventListener('keydown', listener, true);
    return () => window.removeEventListener('keydown', listener, true);
  }, []);

  const shown = Math.max(total, 61);
  const zoomValue = 100 - Math.log((view[1] - view[0]) / 60) / Math.log(shown / 60) * 100;

  return (
    <div
      className={`edit-room${library ? ' with-library' : ''}${settings ? ' with-settings' : ''}`}
      onMouseDown={(e) => {
        // The keyboard stays with the timeline: a clicked button does not take it, a field gives it back.
        const target = e.target as HTMLElement;
        if (target.closest('input, select, textarea, pre')) return;
        if (target.closest('button')) e.preventDefault();
        (document.activeElement as HTMLElement | null)?.blur();
      }}
      onPointerDown={(e) => {
        if (menu && !(e.target as HTMLElement).closest('.er-menu, [aria-haspopup]')) setMenu(null);
      }}
    >
      <Top
        projectName={projectName}
        onBackToWorkspace={onBackToWorkspace}
        section={section}
        sections={sections}
        total={total}
        fps={fps}
        onSection={goSection}
        onWholeVideo={() => { setMenu(null); setView([0, Math.max(60, total * 1.005)]); }}
        room={onShots && 'edit'}
        onRoom={() => onShots!(canOpen ? { clip: { section: selected!.edit.section, id: selected!.clip.id } } : undefined)}
        menu={menu}
        onMenu={setMenu}
        onExport={onExport}
      >
        <button type="button" role="menuitemcheckbox" aria-checked={snapping} onClick={() => setSnapping(!snapping)}>Snap<span>{snapping ? 'On' : 'Off'}</span></button>
        <button type="button" role="menuitemcheckbox" aria-checked={closeGaps} onClick={() => setCloseGaps(!closeGaps)}>Close gaps<span>{closeGaps ? 'On' : 'Off'}</span></button>
        <button type="button" role="menuitem" onClick={() => { setMenu(null); setShowFile(true); }}>Show the edit file</button>
        <button type="button" role="menuitem" onClick={() => { setMenu(null); onPanel('queue'); }}>Render queue{queueCount > 0 && <span>{queueCount} running</span>}</button>
        <button type="button" role="menuitem" onClick={() => { setMenu(null); onPanel('terminal'); }}>Terminal</button>
        <Keys keys={KEYS} />
      </Top>

      {library && <Library shots={shots} config={config} onClose={closeLibrary} onTouch={touch} onDrag={drag} onDrop={drop} onPick={pick} />}

      <div className="er-view">
        <div ref={space} className="space">
          <div className="picture-reset" style={{ width: pictureWidth, height: pictureWidth * height / width }}>
            {picture}
          </div>
          <div ref={empty} className="er-empty" hidden>No picture here</div>
        </div>
      </div>

      {settings && <ClipSettings selected={selected} source={source} onChange={change} />}

      <div className="er-bar">
        <div>
          <button type="button" className="text" aria-expanded={library} title="Shots, video and sound to drag in" onClick={() => setLibrary(!library)}><Icon name="add" />Add</button>
          {selected && (
            <div className="clip-buttons">
              {canOpen && <button type="button" className="text" title="Open the shot (Enter)" onClick={() => openShot(selection!)}>Open shot</button>}
              {selected.track !== 'FX' && <button type="button" className="icon" aria-label="Split" title="Split at the playhead (S)" onClick={split}><Icon name="split" /></button>}
              <button type="button" className="icon" aria-label="Delete" title="Delete" onClick={remove}><Icon name="remove" /></button>
              <button type="button" className="icon" aria-label="Settings" title="Settings of this clip" aria-expanded={settings} onClick={() => setSettings(!settings)}><Icon name="settings" /></button>
            </div>
          )}
        </div>
        <div>
          <button type="button" className="icon" aria-label="Previous cut" title="Previous cut" onClick={() => cut(-1)}><Icon name="back" /></button>
          <button type="button" className="icon play" aria-label={playing ? 'Pause' : 'Play'} title="Play (Space)" onClick={togglePlay}><Icon name={playing ? 'pause' : 'play'} /></button>
          <button type="button" className="icon" aria-label="Next cut" title="Next cut" onClick={() => cut(1)}><Icon name="next" /></button>
          <div className="time"><b ref={time} /> <span>{timecode(total, fps, false)}</span></div>
        </div>
        <div>
          {words.size > 0 && <button type="button" className="text" aria-pressed={captions} title="Show the words of the voice on the picture" onClick={toggleCaptions}>Captions</button>}
          <input type="range" min="0" max="100" step="any" aria-label="Zoom" title="Zoom" value={Math.min(100, Math.max(0, zoomValue))} onChange={(e) => zoom(60 * (shown / 60) ** (1 - Number(e.target.value) / 100))} />
        </div>
      </div>

      {sections.length > 0
        ? (
          <EditTimeline
            sections={sections}
            shots={shots}
            config={config}
            store={editStore}
            playhead={playhead}
            selection={selection}
            onSelect={setSelection}
            view={view}
            onView={setView}
            snapping={snapping}
            closeGaps={closeGaps}
            durations={durations}
            words={words}
            onOpenShot={openShot}
            onSection={goSection}
            onMessage={say}
            handleRef={timeline}
          />
        )
        : <div className="er-timeline" />}

      {showFile && sections.length > 0 && (
        <EditFileText
          placed={sections.find((s) => s.edit.section === section) ?? sections[0]}
          before={past.at(-1)?.get(section)}
          file={files.get(section)}
          onClose={() => setShowFile(false)}
        />
      )}
      {(problem ?? message) && <div className="er-message" role={problem ? 'alert' : 'status'}>{problem ?? message}</div>}
    </div>
  );
});

/** A section fills the timeline, with a little room at the end. */
function wholeSection(placed: PlacedSection | undefined, fallback: number): View {
  const { start, length } = placed ?? { start: 0, length: fallback };
  return [start, start + Math.max(60, length * 1.03)];
}

interface EditFileTextProps {
  placed: PlacedSection;
  before?: PlacedSection['edit'];
  file?: string;
  onClose: () => void;
}

const EditFileText: React.FC<EditFileTextProps> = ({ placed, before, file, onClose }) => {
  const old = before && new Set(formatEdit(before).split('\n'));
  const lines = formatEdit(placed.edit).split('\n');
  const marked = old && lines.some((line) => !old.has(line));
  return (
    <div className="er-file">
      <div className="head"><b>{file ?? placed.edit.section}</b><span className="space" /><button type="button" className="text" onClick={onClose}>Close</button></div>
      <p>The whole section, one line per clip. It saves by itself.{marked && ' Your last change is marked.'}</p>
      <pre>{lines.map((line, i) => <React.Fragment key={i}>{old && !old.has(line) ? <mark>{line}</mark> : line}{'\n'}</React.Fragment>)}</pre>
    </div>
  );
};
