import React, { useEffect, useRef, useState } from 'react';

export type Props = Record<string, unknown>;

export interface PropsPanelProps {
  defaults: Props;
  /** What is set on top of the defaults. */
  own: Props;
  /** Called with the new own props. Not `done` while a slider moves. */
  onChange: (own: Props, done: boolean) => void;
  /** Whether they are saved in a clip. */
  saved: boolean;
}

/** `framesPerDay` reads as "Frames per day". */
export const labelOf = (key: string): string => {
  const words = key.replace(/_/g, ' ').replace(/([a-z\d])([A-Z])/g, (_, a: string, b: string) => `${a} ${b.toLowerCase()}`);
  return words[0].toUpperCase() + words.slice(1);
};

/** Only what differs from the defaults is kept. */
export function without(defaults: Props, own: Props): Props {
  return Object.fromEntries(Object.entries(own).filter(([key, value]) => JSON.stringify(value) !== JSON.stringify(defaults[key])));
}

/** A range that leaves room in both directions, and takes in the current value. */
export function rangeOf(start: number, value: number): { min: number; max: number; step: number } {
  const whole = Number.isInteger(start);
  const size = !whole && Math.abs(start) <= 1 ? 1 : nice(Math.max(Math.abs(start), 5) * 2);
  const min = start < 0 ? -size : 0;
  return { min: Math.min(min, value), max: Math.max(size, value), step: whole ? 1 : size / 100 };
}

function nice(n: number): number {
  const unit = 10 ** Math.floor(Math.log10(n));
  return Math.ceil(n / unit) * unit;
}

/** A control for every prop of the shot. */
export const PropsPanel: React.FC<PropsPanelProps> = ({ defaults, own, onChange, saved }) => {
  const [json, setJson] = useState(false);
  const all = { ...defaults, ...own };
  const keys = Object.keys(all);

  const set = (key: string, value: unknown, done = true) => onChange(without(defaults, { ...own, [key]: value }), done);
  return (
    <div className="props">
      {!keys.length && !json && <p>This shot has no props yet. Ask for some, or change the numbers in the code.</p>}
      {json
        ? <JsonField key={JSON.stringify(all)} label="All props" rows={Math.min(24, JSON.stringify(all, null, 2).split('\n').length + 1)} value={all} onEnter={(value) => onChange(without(defaults, value as Props), true)} />
        : keys.map((key) => (
          <Control key={key} name={labelOf(key)} start={defaults[key] ?? all[key]} value={all[key]} changed={key in own && key in defaults} onChange={(value, done) => set(key, value, done)} />
        ))}
      <div className="foot">
        <button type="button" className="text" onClick={() => setJson(!json)}>{json ? 'As controls' : 'As JSON'}</button>
        {Object.keys(own).length > 0 && <button type="button" className="text" onClick={() => onChange({}, true)}>Reset all</button>}
      </div>
      {!saved && (json || keys.length > 0) && <p>This shot is not in the video, so these values stay only until you open another one. They also go into an export.</p>}
    </div>
  );
};

interface ControlProps {
  name: string;
  /** The default, which decides the kind of control. */
  start: unknown;
  value: unknown;
  changed: boolean;
  onChange: (value: unknown, done: boolean) => void;
}

const COLOR = /^#[\da-f]{6}$/i;

const Control: React.FC<ControlProps> = ({ name, start, value, changed, onChange }) => {
  const title = changed ? `Default: ${typeof start === 'string' ? start : JSON.stringify(start)}. Double-click for it.` : undefined;
  const label = <span className={changed ? 'name changed' : 'name'} title={title} onDoubleClick={changed ? () => onChange(start, true) : undefined}>{name}</span>;

  if (typeof value === 'number') {
    return (
      <div className="prop">
        {label}
        <Slider name={name} start={typeof start === 'number' ? start : value} value={value} onChange={onChange} />
        <TextField name={name} className="number" value={String(value)} onEnter={(text) => {
          const number = Number(text.replace(',', '.'));
          if (text.trim() && Number.isFinite(number)) onChange(number, true);
        }} />
      </div>
    );
  }
  if (typeof value === 'boolean') {
    return <label className="prop">{label}<input type="checkbox" checked={value} onChange={(e) => onChange(e.target.checked, true)} /></label>;
  }
  if (typeof value === 'string') {
    return (
      <div className="prop">
        {label}
        {COLOR.test(value) && <ColorField name={name} value={value} onChange={onChange} />}
        <TextField name={name} className={COLOR.test(value) ? 'hex' : 'words'} value={value} onEnter={(text) => onChange(text, true)} />
      </div>
    );
  }
  return <JsonField key={JSON.stringify(value)} label={name} rows={4} value={value} onEnter={(next) => onChange(next, true)} />;
};

/** Shows every step on the way and saves the last one. */
const Slider: React.FC<{ name: string; start: number; value: number; onChange: ControlProps['onChange'] }> = ({ name, start, value, onChange }) => {
  const { min, max, step } = rangeOf(start, value);
  const field = useWhenDone((text) => onChange(Number(text), true));
  return (
    <input
      ref={field} type="range" aria-label={name} min={min} max={max} step={step} value={value}
      style={{ '--part': `${(value - min) / (max - min) * 100}%` } as React.CSSProperties}
      onChange={(e) => onChange(Number(e.target.value), false)}
    />
  );
};

/** The browser's own change event comes once, when the slider is let go or the colour picker closes. React's comes all the time. */
function useWhenDone(done: (value: string) => void): React.RefObject<HTMLInputElement | null> {
  const field = useRef<HTMLInputElement>(null);
  const latest = useRef(done);
  latest.current = done;
  useEffect(() => {
    const element = field.current!;
    const onDone = () => latest.current(element.value);
    element.addEventListener('change', onDone);
    return () => element.removeEventListener('change', onDone);
  }, []);
  return field;
}

const ColorField: React.FC<{ name: string; value: string; onChange: ControlProps['onChange'] }> = ({ name, value, onChange }) => {
  const field = useWhenDone((color) => onChange(color, true));
  return <input ref={field} type="color" aria-label={`${name}, pick`} value={value} onChange={(e) => onChange(e.target.value, false)} />;
};

const TextField: React.FC<{ name: string; className: string; value: string; onEnter: (text: string) => void }> = ({ name, className, value, onEnter }) => {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  return (
    <input
      className={className} aria-label={name} value={text} spellCheck={false}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => { if (text !== value) onEnter(text); setText(value); }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
        if (e.key === 'Escape') setText(value);
      }}
    />
  );
};

/** Anything else, as text. Taken over as soon as it can be read. */
const JsonField: React.FC<{ label: string; rows: number; value: unknown; onEnter: (value: unknown) => void }> = ({ label, rows, value, onEnter }) => {
  const [text, setText] = useState(() => JSON.stringify(value, null, 2));
  const [wrong, setWrong] = useState(false);
  const finish = () => {
    try {
      const next = JSON.parse(text);
      setWrong(false);
      if (JSON.stringify(next) !== JSON.stringify(value)) onEnter(next);
    } catch {
      setWrong(true);
    }
  };
  return (
    <label className="prop json">
      <span className="name">{label}{wrong && <em role="alert">This is not valid JSON.</em>}</span>
      <textarea rows={rows} spellCheck={false} value={text} onChange={(e) => setText(e.target.value)} onBlur={finish} />
    </label>
  );
};
