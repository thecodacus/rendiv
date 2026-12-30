import { execFile } from 'node:child_process';
import { copyFile, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, extname, join, relative, resolve, sep } from 'node:path';
import { transformWithEsbuild, type ViteDevServer } from 'vite';

export interface SourceMistake {
  message: string;
  /** Counted from 1. */
  line?: number;
  column?: number;
}

export type SaveResult =
  /** Written. `text` is what the file holds now, which is more than was sent when it had changed meanwhile. */
  | { text: string; merged: boolean }
  /** Not written, because the text cannot be read as code. */
  | { mistake: SourceMistake }
  /** Not written, because someone else changed the same lines. `conflict` is the text on disk. */
  | { conflict: string };

export const SOURCE_FILE = /\.[jt]sx?$/;
const TAKE = /\.take(\d+)$/;

/** The source files of the project's shots. Only files the page has loaded can be read and written. */
export class ShotFiles {
  /** Reads and writes run one after the other. */
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private server: ViteDevServer) {}

  private run<T>(task: () => Promise<T>): Promise<T> {
    const result = this.queue.then(task);
    this.queue = result.catch(() => {});
    return result;
  }

  private allowed(path: string): string {
    const file = resolve(path);
    const inside = file.startsWith(process.cwd() + sep) && !relative(process.cwd(), file).split(sep).includes('node_modules');
    if (!inside || !SOURCE_FILE.test(file) || !this.server.environments.client.moduleGraph.fileToModulesMap.has(file)) {
      throw new Error(`${path} is not a source file of this project`);
    }
    return file;
  }

  read(path: string): Promise<{ text: string; mistake?: SourceMistake }> {
    return this.run(async () => {
      const file = this.allowed(path);
      const text = await readFile(file, 'utf-8');
      return { text, mistake: await findMistake(file, text) };
    });
  }

  /** Writes a text that was made from `base`. Changes made to the file in the meantime are kept. */
  save(path: string, text: string, base: string): Promise<SaveResult> {
    return this.run(async () => {
      const file = this.allowed(path);
      const mistake = await findMistake(file, text);
      if (mistake) return { mistake };
      const current = await readFile(file, 'utf-8');
      if (current === base) {
        await writeFile(file, text);
        return { text, merged: false };
      }
      const both = await merge(text, base, current);
      if (both === null || await findMistake(file, both)) return { conflict: current };
      await writeFile(file, both);
      return { text: both, merged: both !== text };
    });
  }

  /** Copies a shot as its next take. Returns the name of the new shot. */
  newTake(from: string): Promise<string> {
    return this.run(async () => {
      const file = this.allowed(from);
      const extension = extname(file);
      const shot = basename(file, extension).replace(TAKE, '');
      const names = (await readdir(dirname(file))).map((name) => basename(name, extname(name)));
      const numbers = names.filter((name) => name.replace(TAKE, '') === shot).map((name) => Number(TAKE.exec(name)?.[1] ?? 1));
      const name = `${shot}.take${Math.max(...numbers) + 1}`;
      await copyFile(file, join(dirname(file), name + extension), 1 /* COPYFILE_EXCL */);
      return name;
    });
  }

  /** Makes an empty shot in the folder of another one. */
  newShot(beside: string, name: string, length: number, words: string): Promise<void> {
    return this.run(async () => {
      const file = this.allowed(beside);
      if (!/^\w+$/.test(name)) throw new Error('A name has only letters, digits and _.');
      const taken = (await readdir(dirname(file))).some((other) => basename(other, extname(other)).toLowerCase() === name.toLowerCase());
      if (taken) throw new Error(`There is already a file named ${name} in this folder.`);
      await writeFile(join(dirname(file), `${name}.tsx`), emptyShot(name, length, words), { flag: 'wx' });
    });
  }
}

async function findMistake(file: string, text: string): Promise<SourceMistake | undefined> {
  try {
    await transformWithEsbuild(text, file, { sourcemap: false });
    return undefined;
  } catch (error) {
    const [first] = (error as { errors?: { text: string; location?: { line: number; column: number } | null }[] }).errors ?? [];
    if (!first) throw error;
    return { message: first.text, line: first.location?.line, column: first.location && first.location.column + 1 || undefined };
  }
}

/** Both changes to `base` in one text, or null when they touch the same lines. */
async function merge(mine: string, base: string, theirs: string): Promise<string | null> {
  const folder = await mkdtemp(join(tmpdir(), 'rendiv-merge-'));
  try {
    const files = await Promise.all(Object.entries({ mine, base, theirs }).map(async ([name, text]) => {
      const file = join(folder, name);
      await writeFile(file, text);
      return file;
    }));
    // Fails on a conflict, and when git is not there. The user decides in both cases.
    return await new Promise((done) => {
      execFile('git', ['merge-file', '-p', ...files], { maxBuffer: 1e8 }, (error, stdout) => done(error ? null : stdout));
    });
  } finally {
    await rm(folder, { recursive: true });
  }
}

function emptyShot(name: string, length: number, words: string): string {
  // `0k_rain` is a fine name for a file, but not for a component.
  const word = name.replace(/^\d+[a-z]?_/, '').replace(/^[^A-Za-z]+/, '') || 'Shot';
  const component = word[0].toUpperCase() + word.slice(1);
  const title = words ? `“${words}”` : name;
  return `import React from 'react';
import { Fill } from '@rendiv/core';

/** ${(words ? `Covers ${title}.` : 'Empty shot.').replaceAll('*/', '')} */
export const durationInFrames = ${length};

export const ${component}: React.FC = () => (
  <Fill style={{ background: '#2a2f36', color: '#fff', alignItems: 'center', justifyContent: 'center', fontFamily: 'system-ui, sans-serif', textAlign: 'center' }}>
    <div style={{ fontSize: 60, padding: '0 10%' }}>{${JSON.stringify(title)}}</div>
    <div style={{ fontSize: 36, marginTop: 32, opacity: 0.7 }}>Empty shot. Ask for what it should show.</div>
  </Fill>
);
`;
}
