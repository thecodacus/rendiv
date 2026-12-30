// @vitest-environment node
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createServer, type ViteDevServer } from 'vite';
import { createServer as createHttpServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdtemp, mkdir, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { rendivStudioPlugin } from '../src/vite-plugin-studio';

const BEFORE = '{"section": "Hook", "n": 1}';
const cwd = process.cwd();
let root: string;
let vite: ViteDevServer;
let http: Server;
let api: string;
const sent: { type: string; event?: string; data?: { file: string; text: string } }[] = [];

const read = (file: string) => readFile(join(root, file), 'utf-8');
const put = (body: object) => fetch(api, { method: 'PUT', body: JSON.stringify(body) });
const updates = () => sent.filter((m) => m.event === 'rendiv:edit-file').map((m) => m.data);
async function until(check: () => boolean): Promise<void> {
  for (let i = 0; i < 100 && !check(); i++) await new Promise((r) => setTimeout(r, 30));
}

beforeAll(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), 'rendiv-edit-')));
  await mkdir(join(root, 'src'));
  await writeFile(join(root, 'src/hook.edit.json'), BEFORE);
  await writeFile(join(root, 'src/unused.edit.json'), BEFORE);
  await writeFile(join(root, 'src/other.json'), '{}');
  await writeFile(join(root, 'src/main.js'), "import a from './hook.edit.json'; import b from './other.json'; console.log(a, b);");
  process.chdir(root);
  vite = await createServer({
    root, configFile: false, logLevel: 'silent', optimizeDeps: { noDiscovery: true },
    server: { middlewareMode: true, ws: false },
    plugins: [rendivStudioPlugin({ studioHtmlFileName: 'x.html', entryPoint: 'src/main.js' })],
  });
  const hot = vite.environments.client.hot;
  const hotSend = hot.send.bind(hot);
  hot.send = ((message: never) => { sent.push(message); hotSend(message); }) as typeof hot.send;
  http = createHttpServer(vite.middlewares);
  await new Promise<void>((resolve) => http.listen(0, '127.0.0.1', resolve));
  api = `http://127.0.0.1:${(http.address() as AddressInfo).port}/__rendiv_api__/edits`;
});

afterAll(async () => {
  http.close();
  await vite.close();
  process.chdir(cwd);
  await rm(root, { recursive: true });
});

describe('edit files on the studio server', () => {
  it('has none until the project imports one, then lists that one', async () => {
    expect(await (await fetch(api)).json()).toEqual({ files: [] });
    await vite.transformRequest('/src/main.js');
    await vite.transformRequest('/src/hook.edit.json');
    expect(await (await fetch(api)).json()).toEqual({ files: [{ file: 'src/hook.edit.json', text: BEFORE }] });
  });

  it('saves without telling the page to update, and serves the new text after a reload', async () => {
    sent.length = 0;
    const text = '{"section": "Hook", "n": 2}';
    expect((await put({ file: 'src/hook.edit.json', text, base: BEFORE })).status).toBe(200);
    expect(await read('src/hook.edit.json')).toBe(text);
    expect((await vite.transformRequest('/src/hook.edit.json'))!.code).toContain('n = 2');
    await new Promise((r) => setTimeout(r, 400));
    expect(sent).toEqual([]);
  });

  it('refuses to write over a change it was not told about', async () => {
    const theirs = '{"section": "Hook", "n": 3}';
    await writeFile(join(root, 'src/hook.edit.json'), theirs);
    const response = await put({ file: 'src/hook.edit.json', text: '{}', base: BEFORE });
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ text: theirs });
    expect(await read('src/hook.edit.json')).toBe(theirs);
  });

  it('sends an outside change as data, not as a reload', async () => {
    await new Promise((r) => setTimeout(r, 300));
    sent.length = 0;
    const text = '{"section": "Hook", "n": 4}';
    await writeFile(join(root, 'src/hook.edit.json'), text);
    await until(() => updates().length > 0);
    expect(updates()).toEqual([{ file: 'src/hook.edit.json', text }]);
    expect(sent.filter((m) => m.type !== 'custom')).toEqual([]);
  });

  it('leaves every other file to Vite', async () => {
    sent.length = 0;
    await writeFile(join(root, 'src/other.json'), '{"a": 1}');
    await until(() => sent.length > 0);
    expect(sent.map((m) => m.type)).toEqual(['full-reload']);
  });

  it('only writes edit files that the project imports', async () => {
    for (const file of ['src/unused.edit.json', 'src/other.json', '../x.edit.json']) {
      expect((await put({ file, text: 'x', base: BEFORE })).status).toBe(500);
    }
    expect(await read('src/unused.edit.json')).toBe(BEFORE);
  });
});
