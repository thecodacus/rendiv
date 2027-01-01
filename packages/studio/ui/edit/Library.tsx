import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { CompositionConfig, EditShots } from '@rendiv/core';
import type { AssetEntry } from '../AssetBrowser';
import { trackPointer, type LibraryItem } from './EditTimeline';
import { Icon } from './icons';
import { kindOf } from './media';
import { Picture } from './Picture';
import { shotLength } from './sections';

type Tab = 'shots' | 'video' | 'sound';
const TABS: [Tab, string][] = [['shots', 'Shots'], ['video', 'Video'], ['sound', 'Sound']];
const WIDTH = 109;

export interface LibraryProps {
  shots: EditShots;
  config: CompositionConfig;
  onClose: () => void;
  /** A press on an item: from here on its length is needed. */
  onTouch: (item: LibraryItem) => void;
  onDrag: (item: LibraryItem, x: number, y: number) => void;
  onDrop: (commit: boolean) => void;
  /** A click without dragging. */
  onPick: (item: LibraryItem) => void;
}

/** Everything that can be dragged onto the timeline. */
export const Library: React.FC<LibraryProps> = React.memo(({ shots, config, onClose, onTouch, onDrag, onDrop, onPick }) => {
  const [tab, setTab] = useState<Tab>('shots');
  const [query, setQuery] = useState('');
  const [files, setFiles] = useState<string[]>([]);
  const [ghost, setGhost] = useState<{ name: string; x: number; y: number } | null>(null);

  useEffect(() => {
    let active = true;
    fetch('/__rendiv_api__/assets/list').then((r) => r.json()).then(({ entries }: { entries: AssetEntry[] }) => {
      const flat = (list: AssetEntry[]): string[] => list.flatMap((e) => (e.type === 'directory' ? flat(e.children ?? []) : [e.path]));
      if (active) setFiles(flat(entries));
    }, () => {});
    return () => { active = false; };
  }, []);

  const items = useMemo<LibraryItem[]>(() => {
    const all: LibraryItem[] = tab === 'shots'
      ? Object.keys(shots).map((shot) => ({ shot }))
      : files.filter((file) => (kindOf(file) === 'sound') === (tab === 'sound') && kindOf(file)).map((file) => ({ file }));
    return all.filter((item) => (item.shot ?? item.file!).toLowerCase().includes(query.toLowerCase()));
  }, [tab, files, shots, query]);

  const press = (e: React.PointerEvent, item: LibraryItem) => {
    if (e.button !== 0) return;
    onTouch(item);
    let dragged = false;
    trackPointer(e, (x) => {
      dragged = true;
      setGhost({ name: nameOf(item), x: x.clientX, y: x.clientY });
      onDrag(item, x.clientX, x.clientY);
      return true;
    }, (commit) => {
      setGhost(null);
      if (dragged) onDrop(commit);
      else if (commit) onPick(item);
    });
  };

  return (
    <div className="er-library">
      <div className="head" role="tablist">
        {TABS.map(([key, name]) => (
          <button key={key} type="button" role="tab" aria-selected={tab === key} onClick={() => setTab(key)}>{name}</button>
        ))}
        <span className="space" />
        <button type="button" className="icon" aria-label="Close" onClick={onClose}><Icon name="close" /></button>
      </div>
      <input type="search" placeholder="Search" aria-label="Search" value={query} onChange={(e) => setQuery(e.target.value)} />
      <div className="list">
        <div className={tab === 'sound' ? 'sounds' : 'grid'}>
          {items.map((item) => (
            <div key={item.shot ?? item.file} className="item" title={item.shot ?? item.file} onPointerDown={(e) => press(e, item)}>
              {tab !== 'sound' && <WhenVisible>{() => <ItemPicture item={item} shots={shots} config={config} />}</WhenVisible>}
              <b>{nameOf(item)}</b>
            </div>
          ))}
        </div>
        {items.length === 0 && <p>{query ? 'Nothing found.' : tab === 'shots' ? 'This edit has no shots yet.' : 'Nothing in the public folder yet.'}</p>}
      </div>
      {ghost && <div className="er-ghost" style={{ transform: `translate(${ghost.x + 10}px, ${ghost.y + 10}px)` }}>{ghost.name}</div>}
    </div>
  );
});

const nameOf = (item: LibraryItem): string => item.shot ?? item.file!.split('/').pop()!.replace(/\.\w+$/, '');

const ItemPicture: React.FC<{ item: LibraryItem; shots: EditShots; config: CompositionConfig }> = ({ item, shots, config }) => {
  const length = shotLength(shots, item);
  return (
    <Picture
      shotName={item.shot}
      shot={item.shot === undefined ? undefined : shots[item.shot]}
      file={item.file}
      frame={length === undefined ? config.fps : Math.floor(length / 2)}
      width={WIDTH}
      config={config}
    />
  );
};

/** Pictures cost work, so a long list only takes those that are scrolled into view. */
export const WhenVisible: React.FC<{ children: () => React.ReactNode }> = ({ children }) => {
  const ref = useRef<HTMLDivElement>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      setSeen(true);
      observer.disconnect();
    });
    observer.observe(ref.current!);
    return () => observer.disconnect();
  }, []);
  return <div ref={ref} className="frame">{seen && children()}</div>;
};
