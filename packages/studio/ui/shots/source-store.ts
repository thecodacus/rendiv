import { useEffect, useSyncExternalStore } from 'react';

export interface SourceMistake {
  message: string;
  line?: number;
}

/** A source file as the user sees it: maybe with changes that are not saved yet. */
export interface Source {
  text: string;
  /** The text on disk that `text` was made from. */
  base: string;
  past: readonly string[];
  future: readonly string[];
  /** Why the text was not saved, or what is wrong with the file. */
  mistake?: SourceMistake;
  /** Someone else changed the same lines. This is their text. */
  conflict?: string;
  /** Someone else changed the file while there were changes here. */
  changed?: boolean;
  problem?: string;
}

const API = '/__rendiv_api__/source';
/** Typing without a longer pause is one step for undo. */
const PAUSE = 700;
const keyOf = (file: string): string => `rendiv-studio:draft:${(window as unknown as Record<string, unknown>).__RENDIV_PROJECT__ ?? ''}:${file}`;

export const isDirty = (source: Source): boolean => source.text !== source.base;

/** The files of the shots that were looked at, with unsaved changes. Those survive a reload of the page. */
export class SourceStore {
  private sources: ReadonlyMap<string, Source> = new Map();
  private listeners = new Set<() => void>();
  private typed = { file: '', at: 0 };

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  get = (file: string | undefined): Source | undefined => (file === undefined ? undefined : this.sources.get(file));

  private set(file: string, source: Source): void {
    this.sources = new Map(this.sources).set(file, source);
    if (isDirty(source)) sessionStorage.setItem(keyOf(file), JSON.stringify({ text: source.text, base: source.base }));
    else sessionStorage.removeItem(keyOf(file));
    this.listeners.forEach((listener) => listener());
  }

  /** Reads the file, the first time and whenever it changed. Changes that are not saved stay. */
  async load(file: string): Promise<void> {
    const response = await fetch(`${API}?file=${encodeURIComponent(file)}`);
    if (!response.ok) return;
    const { text: disk, mistake } = await response.json() as { text: string; mistake?: SourceMistake };
    const known = this.sources.get(file);
    const draft = known ?? JSON.parse(sessionStorage.getItem(keyOf(file)) ?? 'null') as { text: string; base: string } | null;
    if (!draft) return this.set(file, { text: disk, base: disk, past: [], future: [], mistake });
    const { text, base } = draft;
    const { past = [], future = [] } = known ?? {};
    if (text !== base && text !== disk) return this.set(file, { past, future, ...known, text, base, changed: disk !== base });
    this.set(file, text === disk
      ? { text, base: disk, past, future, mistake }
      : { text: disk, base: disk, past: [...past, text], future: [], mistake });
  }

  edit(file: string, text: string): void {
    const source = this.sources.get(file)!;
    const now = Date.now();
    const goesOn = this.typed.file === file && now - this.typed.at < PAUSE && source.past.length > 0 && source.future.length === 0;
    this.typed = { file, at: now };
    this.set(file, { ...source, text, past: goesOn ? source.past : [...source.past, source.text], future: [] });
  }

  undo(file: string): void {
    const source = this.sources.get(file)!;
    if (!source.past.length) return;
    this.typed.file = '';
    this.set(file, { ...source, mistake: undefined, text: source.past.at(-1)!, past: source.past.slice(0, -1), future: [...source.future, source.text] });
  }

  redo(file: string): void {
    const source = this.sources.get(file)!;
    if (!source.future.length) return;
    this.typed.file = '';
    this.set(file, { ...source, mistake: undefined, text: source.future.at(-1)!, past: [...source.past, source.text], future: source.future.slice(0, -1) });
  }

  async save(file: string): Promise<void> {
    const { text, base } = this.sources.get(file)!;
    this.typed.file = '';
    let result: { text: string; merged: boolean } | { mistake: SourceMistake } | { conflict: string };
    try {
      const response = await fetch(API, { method: 'PUT', body: JSON.stringify({ file, text, base }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      result = data;
    } catch (error) {
      return this.set(file, { ...this.sources.get(file)!, problem: `Not saved: ${(error as Error).message}` });
    }
    const now = this.sources.get(file)!;
    const { past, future } = now;
    if ('mistake' in result) return this.set(file, { ...now, mistake: result.mistake, problem: undefined });
    if ('conflict' in result) return this.set(file, { ...now, conflict: result.conflict, mistake: undefined, problem: undefined });
    // Typing went on while it was saved.
    if (now.text !== text) return this.set(file, { text: now.text, base: result.merged ? base : result.text, past, future });
    this.set(file, { text: result.text, base: result.text, past: result.merged ? [...past, text] : past, future: result.merged ? [] : future });
  }

  /** Ends a conflict. The text that was not picked is one undo away. */
  async pick(file: string, whose: 'mine' | 'theirs'): Promise<void> {
    const { text, past, conflict } = this.sources.get(file)!;
    const theirs = conflict!;
    if (whose === 'theirs') return this.set(file, { text: theirs, base: theirs, past: [...past, text], future: [] });
    this.set(file, { text, base: theirs, past: [...past, theirs], future: [] });
    await this.save(file);
  }

  /** The server says that a file was written, by whoever. */
  outsideChange(file: string): void {
    if (this.sources.has(file)) void this.load(file);
  }
}

export const sourceStore = new SourceStore();

interface Hot {
  on: (event: string, callback: (data: { file: string }) => void) => void;
}
(import.meta as unknown as { hot?: Hot }).hot?.on('rendiv:source-file', ({ file }) => sourceStore.outsideChange(file));

/** A source file, once it is loaded. */
export function useSource(file: string | undefined): Source | undefined {
  useEffect(() => {
    if (file !== undefined) void sourceStore.load(file);
  }, [file]);
  return useSyncExternalStore(sourceStore.subscribe, () => sourceStore.get(file));
}
