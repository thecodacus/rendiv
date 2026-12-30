import React, { useEffect, useState } from 'react';
import type { EditClip, EditData, EditTrackName } from '@rendiv/core';
import { nameOf } from './EditTimeline';
import { kindOf } from './media';
import * as op from './operations';

export interface ClipSettingsProps {
  selected: { edit: EditData; clip: EditClip; track: EditTrackName } | null;
  /** Length of the clip's file in frames, when it has one. */
  source: number;
  onChange: (edit: EditData) => void;
}

/** The numbers of the selected clip. */
export const ClipSettings: React.FC<ClipSettingsProps> = React.memo(({ selected, source, onChange }) => {
  if (!selected) {
    return <div className="er-settings"><div className="head"><b>Settings</b></div><p>Select a clip.</p></div>;
  }
  const { edit, clip, track } = selected;
  const set = (patch: Partial<EditClip>) => {
    const next = { ...clip, ...patch };
    // A file cannot play further than it goes.
    const longest = Math.max(1, Math.floor((source - (next.in ?? 0)) / (next.speed ?? 1)));
    onChange(op.changeClip(edit, clip.id, next.len > longest ? { ...patch, len: longest } : patch));
  };
  const { in: skip = 0, speed = 1, scale = 100, x = 0, y = 0, opacity = 100, volume = 100, enter = '', fadeIn = 0, fadeOut = 0 } = clip;
  const still = op.isStill(clip);
  const heard = clip.file !== undefined && !still && (track !== 'V1' && track !== 'V2' || kindOf(clip.file) === 'video');

  return (
    <div className="er-settings">
      <div className="head"><b title={clip.shot ?? clip.file}>{nameOf(clip)}</b></div>
      <Field name="Length" value={`${clip.len} f`} onEnter={([n]) => set({ len: Math.max(1, Math.round(n)) })} />
      {!still && <Field name="Skip at start" value={`${skip} f`} onEnter={([n]) => set({ in: Math.min(Math.max(0, Math.round(n)), source - 1) })} />}
      {!still && <Field name="Speed" value={`${Math.round(speed * 100)} %`} onEnter={([n]) => set({ speed: between(n, 10, 400) / 100 })} />}
      <hr />
      {op.isPicture(track) && (
        <>
          <Field name="Size" value={`${scale} %`} onEnter={([n]) => set({ scale: between(n, 1, 1000) })} />
          <Field name="Position" value={`${x}, ${y}`} onEnter={([a, b = 0]) => set({ x: a, y: b })} />
          <Field name="Opacity" value={`${opacity} %`} onEnter={([n]) => set({ opacity: between(n, 0, 100) })} />
          <label>
            Comes in with
            <select value={enter} onChange={(e) => {
              set({ enter: e.target.value || undefined });
              e.target.blur();
            }}>
              {TRANSITIONS.map(([key, name]) => <option key={key} value={key}>{name}</option>)}
            </select>
          </label>
        </>
      )}
      {heard && <Field name="Volume" value={`${volume} %`} onEnter={([n]) => set({ volume: between(n, 0, 100) })} />}
      {!op.isPicture(track) && <Field name="Fade in" value={`${fadeIn} f`} onEnter={([n]) => set({ fadeIn: between(Math.round(n), 0, clip.len) })} />}
      <Field name="Fade out" value={`${fadeOut} f`} onEnter={([n]) => set({ fadeOut: between(Math.round(n), 0, clip.len) })} />
      {clip.with !== undefined && <p>Moves with {nameOf(op.findClip(edit, clip.with)!.clip)}.</p>}
    </div>
  );
});

const TRANSITIONS: [string, string][] = [['', 'Cut'], ['fade', 'Fade'], ['slide', 'Slide'], ['wipe', 'Wipe'], ['clock-wipe', 'Clock wipe']];

const between = (n: number, low: number, high: number): number => Math.min(Math.max(n, low), high);

/** A number that is changed by typing. Enter or leaving the field keeps it, Escape does not. */
const Field: React.FC<{ name: string; value: string; onEnter: (numbers: number[]) => void }> = ({ name, value, onEnter }) => {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  const finish = () => {
    const numbers = (text.match(/-?\d+(\.\d+)?/g) ?? []).map(Number);
    if (text !== value && numbers.length) onEnter(numbers);
    setText(value);
  };
  return (
    <label>
      {name}
      <input
        value={text}
        inputMode="decimal"
        onChange={(e) => setText(e.target.value)}
        onFocus={(e) => e.target.select()}
        onBlur={finish}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur();
          if (e.key === 'Escape') setText(value);
        }}
      />
    </label>
  );
};
