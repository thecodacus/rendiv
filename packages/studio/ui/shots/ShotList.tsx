import React, { useEffect, useMemo, useState } from 'react';
import { Icon } from '../edit/icons';
import { WhenVisible } from '../edit/Library';
import { Picture } from '../edit/Picture';
import { shotLength } from '../edit/sections';
import type { ShotGroup, ShotRow } from './shots';

export interface ShotListProps {
  groups: ShotGroup[];
  /** Label and group of the row that is open. */
  current: string;
  currentGroup?: string;
  onOpen: (row: ShotRow) => void;
  /** Makes a new shot. Resolves with why it could not be made. Missing when the project cannot take one. */
  onNew?: (name: string) => Promise<string | null>;
}

const WIDTH = 52;
const HEIGHT = 29;

/** All shots by section. One section is open at a time, except while searching. */
export const ShotList: React.FC<ShotListProps> = React.memo(({ groups, current, currentGroup, onOpen, onNew }) => {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(currentGroup);
  const [naming, setNaming] = useState(false);
  useEffect(() => { if (currentGroup !== undefined) setOpen(currentGroup); }, [currentGroup, current]);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return groups;
    return groups
      .map((group) => ({ ...group, rows: group.name.toLowerCase().includes(q) ? group.rows : group.rows.filter((row) => row.label.toLowerCase().includes(q)) }))
      .filter((group) => group.rows.length > 0);
  }, [groups, query]);

  return (
    <div className="sr-list">
      <div className="head">
        <b>Shots</b>
        <span className="space" />
        {onNew && <button type="button" className="icon" aria-label="New shot" title="New shot" aria-expanded={naming} onClick={() => setNaming(!naming)}><Icon name="add" /></button>}
      </div>
      {naming && <NewShot onNew={onNew!} onDone={() => setNaming(false)} />}
      <input type="search" placeholder="Search" aria-label="Search shots" value={query} onChange={(e) => setQuery(e.target.value)} />
      <div className="list">
        {shown.map((group) => {
          const isOpen = query.trim() !== '' || group.name === open;
          return (
            <React.Fragment key={group.name}>
              <button type="button" className="group" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? undefined : group.name)}>
                {group.name}<span>{group.rows.length}</span>
              </button>
              {isOpen && group.rows.map((row) => (
                <button
                  key={row.id} type="button" className="shot" title={row.title}
                  aria-current={row.label === current && group.name === currentGroup}
                  onClick={() => onOpen(row)}
                >
                  <WhenVisible>{() => <RowPicture row={row} />}</WhenVisible>
                  <b>{row.label}</b>
                </button>
              ))}
            </React.Fragment>
          );
        })}
        {!shown.length && <p>{query ? 'Nothing found.' : 'This project has no shots yet.'}</p>}
      </div>
    </div>
  );
});

const RowPicture: React.FC<{ row: ShotRow }> = ({ row: { id, shot, props, config } }) => {
  const width = Math.min(WIDTH, Math.round(HEIGHT * config.width / config.height));
  const length = shotLength({ [id]: shot }, { shot: id, props })!;
  return (
    <div className="picture" style={{ width, height: Math.round(width * config.height / config.width) }}>
      <Picture shotName={id} shot={shot} props={props} frame={Math.floor(length / 2)} width={width} config={config} />
    </div>
  );
};

const NewShot: React.FC<{ onNew: (name: string) => Promise<string | null>; onDone: () => void }> = ({ onNew, onDone }) => {
  const [name, setName] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  return (
    <form
      className="new"
      onSubmit={(e) => {
        e.preventDefault();
        void onNew(name.trim()).then((why) => (why === null ? onDone() : setProblem(why)));
      }}
    >
      <input
        autoFocus aria-label="Name of the new shot" placeholder="Name, then Enter" value={name}
        onChange={(e) => { setName(e.target.value); setProblem(null); }}
        onKeyDown={(e) => { if (e.key === 'Escape') onDone(); }}
      />
      {problem && <p role="alert">{problem}</p>}
    </form>
  );
};
