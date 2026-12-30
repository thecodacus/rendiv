import React from 'react';
// @ts-ignore — Vite asset import, no types needed
import logoUrl from '../logo.svg';
import { Icon } from './icons';
import { Rooms, type Room } from './Rooms';
import { timecode, type PlacedSection } from './sections';
import { editStore, useEdits } from './use-edits';

export type Menu = 'sections' | 'more' | null;

export interface TopProps {
  projectName: string;
  onBackToWorkspace?: () => void;
  /** The section on screen, and all of them. None in a project without an edit. */
  section?: string;
  sections: PlacedSection[];
  total: number;
  fps: number;
  onSection: (section: PlacedSection) => void;
  onWholeVideo: () => void;
  /** Missing when there is only one room. */
  room?: Room;
  onRoom: (room: Room) => void;
  menu: Menu;
  onMenu: (menu: Menu) => void;
  onExport: () => void;
  /** What the menu behind the three dots offers. */
  children: React.ReactNode;
}

/** The top bar, the same in both rooms. */
export const Top: React.FC<TopProps> = (props) => {
  const { projectName, onBackToWorkspace, section, sections, total, fps, onSection, onWholeVideo, room, onRoom, menu, onMenu, onExport, children } = props;
  const { edits, past, future } = useEdits();
  const toggle = (name: Menu) => onMenu(menu === name ? null : name);
  return (
    <div className="er-top">
      <img src={logoUrl} alt="Rendiv" />
      {onBackToWorkspace
        ? <button type="button" className="path" title="Back to projects" onClick={onBackToWorkspace}>{projectName}</button>
        : <span className="path">{projectName}</span>}
      {section !== undefined && (
        <>
          <span className="path">/</span>
          <button type="button" className="text" aria-haspopup="menu" aria-expanded={menu === 'sections'} title="Go to a section" onClick={() => toggle('sections')}>
            {section}<Icon name="down" />
          </button>
        </>
      )}
      {menu === 'sections' && (
        <div className="er-menu sections" role="menu">
          {sections.map((s) => (
            <button key={s.edit.section} type="button" role="menuitem" aria-current={s.edit.section === section} onClick={() => onSection(s)}>
              {s.edit.section}<span>{timecode(s.length, fps, false)}</span>
            </button>
          ))}
          <button type="button" role="menuitem" onClick={onWholeVideo}>
            Whole video<span>{timecode(total, fps, false)}</span>
          </button>
        </div>
      )}
      {room && <Rooms room={room} onChange={(to) => { if (to !== room) onRoom(to); }} />}
      <span className="space" />
      {edits.size > 0 && (
        <>
          <button type="button" className="icon" aria-label="Undo" title="Undo" disabled={!past.length} onClick={() => editStore.undo()}><Icon name="undo" /></button>
          <button type="button" className="icon" aria-label="Redo" title="Redo" disabled={!future.length} onClick={() => editStore.redo()}><Icon name="redo" /></button>
        </>
      )}
      <button type="button" className="icon" aria-label="More" title="More" aria-haspopup="menu" aria-expanded={menu === 'more'} onClick={() => toggle('more')}><Icon name="more" /></button>
      {menu === 'more' && <div className="er-menu more" role="menu">{children}</div>}
      <button type="button" className="text" onClick={onExport}>Export</button>
    </div>
  );
};

/** The keyboard shortcuts of a room, at the end of its menu. */
export const Keys: React.FC<{ keys: [name: string, key: string][] }> = ({ keys }) => (
  <dl>{keys.map(([name, key]) => <div key={name}><dt>{name}</dt><dd>{key}</dd></div>)}</dl>
);
