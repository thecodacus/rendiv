import type { EditData } from '@rendiv/core';
import { formatEdit, parseEdit } from './format';

/** Edits by section. Never mutated, so an old one is a complete undo step. */
export type Edits = ReadonlyMap<string, EditData>;

interface EditFile {
  file: string;
  /** The text on disk as far as the Studio knows. */
  text: string;
}

export interface EditState {
  edits: Edits;
  /** File of each section, relative to the project. */
  files: ReadonlyMap<string, string>;
  past: readonly Edits[];
  future: readonly Edits[];
  /** Why the edit is not what the files say, in words for the user. */
  problem: string | null;
  /** The files have been read, if there are any. */
  loaded: boolean;
}

const API = '/__rendiv_api__/edits';

/**
 * The edit that is being worked on: shown by `<Edit>` at once, saved to its file right after, with undo.
 * Lives outside React, like the timeline overrides, because `<Edit>` comes from the project's own copy of the core.
 */
export class EditStore {
  private state: EditState = { edits: new Map(), files: new Map(), past: [], future: [], problem: null, loaded: false };
  private disk = new Map<string, EditFile>();
  private listeners = new Set<() => void>();
  /** The real edit while a drag shows another one. */
  private before: Edits | null = null;
  /** Saves run one after the other. */
  private saving: Promise<void> = Promise.resolve();

  getState = (): EditState => this.state;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  private set(update: Partial<EditState>): void {
    const { edits } = this.state;
    this.state = { ...this.state, ...update };
    if (this.state.edits !== edits) {
      (window as unknown as Record<string, unknown>).__RENDIV_EDITS__ = this.state.edits;
      document.dispatchEvent(new CustomEvent('rendiv:edit-change'));
    }
    this.listeners.forEach((listener) => listener());
  }

  async load(): Promise<void> {
    const response = await fetch(API);
    if (!response.ok) return this.set({ problem: 'The edit files could not be read.', loaded: true });
    const { files } = await response.json() as { files: EditFile[] };
    const edits = new Map<string, EditData>();
    const names = new Map<string, string>();
    let problem: string | null = null;
    for (const { file, text } of files) {
      try {
        const edit = parseEdit(text);
        if (names.has(edit.section)) {
          problem = `${names.get(edit.section)} and ${file} are both named "${edit.section}". Only the first one is used.`;
          continue;
        }
        names.set(edit.section, file);
        edits.set(edit.section, edit);
        this.disk.set(edit.section, { file, text });
      } catch (error) {
        problem = `${file} has a mistake: ${(error as Error).message}`;
      }
    }
    this.set({ edits, files: names, problem, loaded: true });
  }

  /** The edit without an unfinished drag. */
  private real(): Edits {
    return this.before ?? this.state.edits;
  }

  /**
   * Shows an edit while the user drags, without saving it. `from` is the edit the drag started on;
   * false when that was replaced in the meantime, for example by an agent.
   */
  preview(from: Edits, next: EditData): boolean {
    if (this.real() !== from) return false;
    this.before = from;
    this.set({ edits: new Map(from).set(next.section, next) });
    return true;
  }

  endPreview(): void {
    if (!this.before) return;
    const edits = this.before;
    this.before = null;
    this.set({ edits });
  }

  /** One finished action of the user: shown, saved, and one step for undo. */
  change(...changed: EditData[]): void {
    const edits = this.real();
    const { past } = this.state;
    if (changed.every((next) => edits.get(next.section) === next)) return this.endPreview();
    this.before = null;
    const all = new Map(edits);
    for (const next of changed) all.set(next.section, next);
    this.set({ edits: all, past: [...past, edits], future: [] });
    this.save();
  }

  undo(): void {
    this.endPreview();
    const { edits, past, future } = this.state;
    if (!past.length) return;
    this.set({ edits: past[past.length - 1], past: past.slice(0, -1), future: [...future, edits] });
    this.save();
  }

  redo(): void {
    this.endPreview();
    const { edits, past, future } = this.state;
    if (!future.length) return;
    this.set({ edits: future[future.length - 1], past: [...past, edits], future: future.slice(0, -1) });
    this.save();
  }

  /** Someone else changed a file: an agent, an editor, git. Undo goes back to what was there before. */
  outsideChange(file: string, text: string): void {
    const entry = [...this.disk].find(([, known]) => known.file === file);
    if (!entry) {
      // The file could not be read before. Now it may be.
      void this.load();
      return;
    }
    const [section, known] = entry;
    if (known.text === text) return;
    known.text = text;
    try {
      const edit = parseEdit(text);
      if (edit.section !== section) throw new Error(`its section was renamed to "${edit.section}". Reload the page`);
      const edits = this.real();
      const { past } = this.state;
      if (formatEdit(edit) === formatEdit(edits.get(section)!)) return this.set({ problem: null });
      this.before = null;
      this.set({ edits: new Map(edits).set(section, edit), past: [...past, edits], future: [], problem: null });
    } catch (error) {
      this.set({ problem: `${file} has a mistake: ${(error as Error).message}` });
    }
  }

  /** Resolves when everything is written. */
  saved(): Promise<void> {
    return this.saving;
  }

  private save(): void {
    this.saving = this.saving.then(async () => {
      for (const [section, known] of this.disk) await this.put(section, known);
      const lost = [...this.state.edits.keys()].find((section) => !this.disk.has(section));
      if (lost !== undefined) this.set({ problem: `"${lost}" does not come from a .edit.json file, so changes to it are not saved.` });
    });
  }

  private async put(section: string, known: EditFile): Promise<void> {
    const text = formatEdit(this.real().get(section)!);
    if (sameEdit(text, known.text)) return;
    try {
      const response = await fetch(API, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ file: known.file, text, base: known.text }),
      });
      if (response.status === 409) return this.outsideChange(known.file, (await response.json()).text);
      if (!response.ok) throw new Error((await response.json()).error);
      known.text = text;
      if (this.state.problem) this.set({ problem: null });
    } catch (error) {
      this.set({ problem: `${known.file} could not be saved: ${(error as Error).message}` });
    }
  }
}

/** A file written by hand in another layout holds the same edit. It is not rewritten until something changes. */
function sameEdit(text: string, onDisk: string): boolean {
  if (text === onDisk) return true;
  try {
    return formatEdit(parseEdit(onDisk)) === text;
  } catch {
    return false;
  }
}
