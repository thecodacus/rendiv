import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import type { ViteDevServer } from 'vite';

export const EDIT_FILE = '.edit.json';

/** The edit files the project imports. Only these can be read and written through the Studio. */
export class EditFiles {
  /** What the Studio last read or wrote, to tell its own writes from outside changes. */
  private known = new Map<string, string>();
  /** Reads and writes run one after the other. */
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private server: ViteDevServer) {}

  private run<T>(task: () => Promise<T>): Promise<T> {
    const result = this.queue.then(task);
    this.queue = result.catch(() => {});
    return result;
  }

  private get graph() {
    return this.server.environments.client.moduleGraph;
  }

  paths(): string[] {
    return [...this.graph.fileToModulesMap.keys()].filter((file) => file.endsWith(EDIT_FILE));
  }

  list(): Promise<{ file: string; text: string }[]> {
    return this.run(() => Promise.all(this.paths().map(async (file) => {
      const text = await readFile(file, 'utf-8');
      this.known.set(file, text);
      return { file, text };
    })));
  }

  /**
   * Writes a file if it still holds `base`, the text the change was made on.
   * Otherwise nothing is written and the text on disk is returned.
   */
  save(path: string, text: string, base: string): Promise<{ conflict?: string }> {
    return this.run(async () => {
      const file = resolve(path);
      if (!this.paths().includes(file)) throw new Error(`${path} is not an edit file of this project`);
      const current = await readFile(file, 'utf-8');
      if (current !== base) {
        this.known.set(file, current);
        return { conflict: current };
      }
      this.known.set(file, text);
      await writeFile(file, text);
      // The page is not reloaded for this. A later reload must not get the old edit from Vite's cache.
      this.graph.onFileChange(file);
      return {};
    });
  }

  /** The new text of a changed file, or null when the Studio wrote it itself. */
  outsideChange(file: string): Promise<string | null> {
    return this.run(async () => {
      const text = await readFile(file, 'utf-8');
      if (this.known.get(file) === text) return null;
      this.known.set(file, text);
      return text;
    });
  }
}
