// @vitest-environment node
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createServer, type ViteDevServer } from 'vite';
import react from '@vitejs/plugin-react';
import { mkdtemp, mkdir, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { ShotFiles } from '../src/shot-files';
import { rendivStudioPlugin } from '../src/vite-plugin-studio';

const cwd = process.cwd();
const FILE = 'src/Counter.tsx';
const TEXT = ['const a = 1;', '', '', '', 'const b = 2;', '', '', '', 'export const Counter = () => <p>{a}{b}</p>;', ''].join('\n');
let root: string;
let vite: ViteDevServer;
let files: ShotFiles;
const read = (file = FILE) => readFile(join(root, file), 'utf-8');
const write = (text: string) => writeFile(join(root, FILE), text);

beforeAll(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), 'rendiv-shots-')));
  await mkdir(join(root, 'src'));
  await write(TEXT);
  await writeFile(join(root, 'src/unused.tsx'), TEXT);
  process.chdir(root);
  vite = await createServer({
    root, configFile: false, logLevel: 'silent', optimizeDeps: { noDiscovery: true },
    server: { middlewareMode: true, ws: false },
    resolve: { alias: { react: dirname(createRequire(import.meta.url).resolve('react/package.json')) } },
    plugins: [react(), rendivStudioPlugin({ studioHtmlFileName: 'x.html', entryPoint: FILE })],
  });
  files = new ShotFiles(vite);
  await vite.environments.client.moduleGraph.ensureEntryFromUrl(`/${FILE}`);
});
afterAll(async () => {
  await vite.close();
  process.chdir(cwd);
  await rm(root, { recursive: true });
});

describe('source files of shots', () => {
  it('are known to the page by component', async () => {
    const { code } = (await vite.transformRequest(`/${FILE}`))!;
    expect(code).toMatch(/__RENDIV_SOURCES__ \?\?= new WeakMap\(\)\)\.set\(_c, "src\/Counter\.tsx"\)/);
  });

  it('do not stop at a constant that React refresh takes for a component', async () => {
    await writeFile(join(root, 'src/Spike.tsx'), [
      'const CALLS = [1, 22];',
      'const REPLAY = CALLS.findIndex((c) => c > 5);',
      "const LABEL = CALLS.reduce((text, c) => text + c, '');",
      'export const Spike = () => <p>{REPLAY}{LABEL}</p>;',
    ].join('\n'));
    const { code } = (await vite.transformRequest('/src/Spike.tsx'))!;
    // What the page runs, without the parts that need Vite's client.
    const start = code.indexOf('const CALLS');
    const body = code.slice(start, code.indexOf('if (import.meta.hot', start)).replace('export ', '');
    const seen: string[] = [];
    const page: { __RENDIV_SOURCES__?: WeakMap<object, string> } = {};
    const Spike = new Function('window', '$RefreshReg$', `${body}; return Spike;`)(page, (_: unknown, name: string) => seen.push(name));
    expect(seen).toEqual(expect.arrayContaining(['REPLAY', 'LABEL', 'Spike']));
    expect(page.__RENDIV_SOURCES__!.get(Spike)).toBe('src/Spike.tsx');
  });

  it('can only be read and written when the page has loaded them', async () => {
    for (const path of ['src/unused.tsx', '../x.tsx', '/etc/hosts', 'package.json']) {
      await expect(files.read(path)).rejects.toThrow('not a source file');
      await expect(files.save(path, '', '')).rejects.toThrow('not a source file');
    }
    expect(await files.read(FILE)).toEqual({ text: TEXT, mistake: undefined });
  });

  it('are saved, but not with a mistake in them', async () => {
    const next = TEXT.replace('1', '3');
    expect(await files.save(FILE, next, TEXT)).toEqual({ text: next, merged: false });
    expect(await files.save(FILE, next.replace('<p>', '<p'), next)).toEqual({ mistake: { message: expect.any(String), line: 9, column: expect.any(Number) } });
    expect(await read()).toBe(next);
  });

  it('keep what someone else changed meanwhile, or ask when it is the same line', async () => {
    const mine = TEXT.replace('a = 1', 'a = 10');
    const theirs = TEXT.replace('b = 2', 'b = 20');
    await write(theirs);
    const both = mine.replace('b = 2', 'b = 20');
    expect(await files.save(FILE, mine, TEXT)).toEqual({ text: both, merged: true });
    expect(await read()).toBe(both);

    const other = TEXT.replace('a = 1', 'a = 99');
    await write(other);
    expect(await files.save(FILE, mine, TEXT)).toEqual({ conflict: other });
    expect(await read()).toBe(other);
  });

  it('become takes and new shots beside them, never over an existing file', async () => {
    expect(await files.newTake(FILE)).toBe('Counter.take2');
    expect(await read('src/Counter.take2.tsx')).toBe(await read());
    expect(await files.newTake(FILE)).toBe('Counter.take3');

    await files.newShot(FILE, 'Rain', 40, 'It rains */ {all} "day"');
    const text = await read('src/Rain.tsx');
    expect(text).toContain('export const durationInFrames = 40;');
    await vite.environments.client.moduleGraph.ensureEntryFromUrl('/src/Rain.tsx');
    expect((await files.read('src/Rain.tsx')).mistake).toBeUndefined();
    await expect(files.newShot(FILE, 'my rain', 1, '')).rejects.toThrow('only letters');
    await expect(files.newShot(FILE, 'RAIN', 1, '')).rejects.toThrow('already');
    await expect(files.newShot(FILE, '../X', 1, '')).rejects.toThrow('only letters');
    await files.newShot(FILE, '0k_snow', 1, '');
    expect(await read('src/0k_snow.tsx')).toContain('export const Snow: React.FC');
  });
});
