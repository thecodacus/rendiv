import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { TimelineEntry, TimelineOverride } from '@rendiv/core';
import { trackPointer, type Playhead } from '../edit/EditTimeline';
import { PICTURE_SEQUENCE } from '../edit/shot-picture';
import { tabToggleStyles } from '../styles';
import { Timeline } from '../Timeline';
import { TimelineEditor } from '../TimelineEditor';
import type { MediaInfo } from '../timeline/types';

/** The sequences inside a composition and what was adjusted there. */
export interface LayerStore {
  entries: TimelineEntry[];
  overrides: Map<string, TimelineOverride>;
  mediaInfo: Map<string, MediaInfo>;
  onChange: (namePath: string, override: TimelineOverride) => void;
  onRemove: (namePath: string) => void;
  onClear: () => void;
  onPositionReset: (namePath: string) => void;
}

export interface LayersProps {
  name: string;
  length: number;
  fps: number;
  playhead: Playhead;
  entries: TimelineEntry[];
  layers: LayerStore;
}

type View = 'editor' | 'tree';
const VIEW = 'rendiv-studio:timeline-view';
const HEIGHT = 'rendiv-studio:timeline-height';

/** The layers of what is on screen, without those of the pictures drawn meanwhile and of the edit itself. */
export function ownLayers(entries: TimelineEntry[], editId: string | null): TimelineEntry[] {
  const byId = new Map(entries.map((entry) => [entry.id, entry]));
  const root = (entry: TimelineEntry): TimelineEntry => {
    const parent = entry.parentId === null ? undefined : byId.get(entry.parentId);
    return parent ? root(parent) : entry;
  };
  return entries.filter((entry) => {
    const { parentId, namePath } = root(entry);
    return parentId !== PICTURE_SEQUENCE && !(editId !== null && namePath.startsWith(`${editId}/`));
  });
}

/** The timeline of one composition by itself: every sequence in it, to move, cut and reorder. */
export const Layers: React.FC<LayersProps> = ({ name, length, fps, playhead, entries, layers }) => {
  const [frame, setFrame] = useState(playhead.frame);
  useEffect(() => {
    setFrame(playhead.frame());
    return playhead.subscribe(setFrame);
  }, [playhead, name]);
  const [view, setView] = useState<View>(() => (localStorage.getItem(VIEW) as View | null) ?? 'editor');
  const [height, setHeight] = useState(() => Number(localStorage.getItem(HEIGHT) ?? 180));
  const box = useRef<HTMLDivElement>(null);
  const changeView = useMemo(() => (next: View) => {
    setView(next);
    localStorage.setItem(VIEW, next);
  }, []);

  const resize = (e: React.PointerEvent) => {
    const bottom = box.current!.getBoundingClientRect().bottom;
    let next = height;
    trackPointer(e, (x) => {
      next = Math.min(Math.max(120, bottom - x.clientY), window.innerHeight * 0.6);
      setHeight(next);
      return true;
    }, () => localStorage.setItem(HEIGHT, String(next)));
  };

  return (
    <div ref={box} className="sr-layers" style={{ height }}>
      <div className="resize" title="Drag for more room" onPointerDown={resize} />
      {view === 'editor' ? (
        <TimelineEditor
          entries={entries}
          currentFrame={frame}
          totalFrames={length}
          fps={fps}
          compositionName={name}
          onSeek={playhead.seek}
          overrides={layers.overrides}
          onOverrideChange={layers.onChange}
          onOverrideRemove={layers.onRemove}
          onOverridesClear={layers.onClear}
          view={view}
          onViewChange={changeView}
          mediaInfo={layers.mediaInfo}
        />
      ) : (
        <>
          <div className="views">
            <div style={tabToggleStyles.container}>
              <button type="button" style={tabToggleStyles.button(false)} onClick={() => changeView('editor')}>Tracks</button>
              <button type="button" style={tabToggleStyles.button(true)}>Tree</button>
            </div>
          </div>
          <Timeline entries={entries} currentFrame={frame} totalFrames={length} fps={fps} onSeek={playhead.seek} compositionName={name} />
        </>
      )}
    </div>
  );
};
