// @vitest-environment node
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createServer, type ViteDevServer } from 'vite';
import { createServer as createHttpServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { existsSync } from 'node:fs';
import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { rendivStudioPlugin } from '../src/vite-plugin-studio';

const bundle = vi.hoisted(() => vi.fn());
const renderMedia = vi.hoisted(() => vi.fn());
vi.mock('@rendiv/bundler', () => ({ bundle }));
vi.mock('@rendiv/renderer', () => ({ renderMedia, renderStill: vi.fn(), closeBrowser: async () => {}, selectComposition: async () => ({ durationInFrames: 10 }) }));

const cwd = process.cwd();
let root: string;
let vite: ViteDevServer;
let http: Server;
const bundles: string[] = [];
const queue = (init?: RequestInit) =>
  fetch(`http://127.0.0.1:${(http.address() as AddressInfo).port}/__rendiv_api__/render/queue`, init).then((res) => res.json());

beforeAll(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), 'rendiv-queue-')));
  process.chdir(root);
  vite = await createServer({
    root, configFile: false, logLevel: 'silent', optimizeDeps: { noDiscovery: true },
    server: { middlewareMode: true, ws: false },
    plugins: [rendivStudioPlugin({ studioHtmlFileName: 'x.html', entryPoint: 'src/index.tsx' })],
  });
  http = createHttpServer(vite.middlewares);
  await new Promise<void>((resolve) => http.listen(0, '127.0.0.1', resolve));
});
beforeEach(() => {
  bundle.mockImplementation(async () => {
    const folder = await mkdtemp(join(root, 'bundle-'));
    await writeFile(join(folder, 'voice.wav'), 'sound');
    bundles.push(folder);
    return folder;
  });
});
afterAll(async () => {
  http.close();
  await vite.close();
  process.chdir(cwd);
  await rm(root, { recursive: true });
});

async function exportVideo() {
  const body = JSON.stringify({ compositionId: 'Video', compositionName: 'Video', renderType: 'video', codec: 'mp4', outputPath: 'out/a.mp4', totalFrames: 10 });
  const { job } = await queue({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body });
  const now = async () => (await queue()).jobs.find((j: { id: string }) => j.id === job.id);
  await vi.waitFor(async () => expect((await now()).status).toMatch(/done|error/));
  return now();
}

describe('an export', () => {
  it('shows how far the joining of the frames is', async () => {
    let go = () => {};
    renderMedia.mockImplementationOnce(async ({ onProgress }) => {
      onProgress({ progress: 0.95, renderedFrames: 10, totalFrames: 10 });
      await new Promise<void>((resolve) => { go = resolve; });
      return {};
    });
    const finished = exportVideo();
    await vi.waitFor(async () => expect((await queue()).jobs.at(-1)).toMatchObject({ status: 'encoding', progress: 0.95 }));
    go();
    await finished;
  });

  it.each([
    [{ status: 'done' }, async () => ({})],
    [{ status: 'error', error: 'No sound' }, async () => { throw new Error('No sound'); }],
  ])('leaves no bundle behind: %o', async (result, render) => {
    renderMedia.mockImplementationOnce(async ({ serveUrl }) => {
      expect(existsSync(join(serveUrl, 'voice.wav'))).toBe(true);
      return render();
    });
    expect(await exportVideo()).toMatchObject(result);
    await vi.waitFor(() => expect(existsSync(bundles.at(-1)!)).toBe(false));
  });
});
