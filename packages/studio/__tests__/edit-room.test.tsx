import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from 'vitest';
import React from 'react';
import { act, fireEvent } from '@testing-library/react';
import { Composition, Edit, editDuration, setRootComponent, useFrame, type EditData, type EditShots } from '@rendiv/core';
import { createStudioApp } from '../ui/StudioApp';
import { formatEdit } from '../ui/edit/format';

const Scene: React.FC = () => <div>{`scene ${useFrame()}`}</div>;
const Sky: React.FC = () => <div>{`sky ${useFrame()}`}</div>;
const shots: EditShots = {
  Scene: { component: Scene, durationInFrames: 50 },
  Sky: { component: Sky, durationInFrames: 30 },
};
const hook: EditData = {
  section: 'Hook',
  tracks: {
    V2: [],
    V1: [{ id: 'c01', shot: 'Scene', at: 0, len: 50 }, { id: 'c02', shot: 'Sky', at: 50, len: 30 }],
    VO: [], FX: [{ id: 's01', file: 'pop.mp3', at: 50, len: 5, with: 'c02' }], MU: [],
  },
};
const end: EditData = { section: 'End', tracks: { V2: [], V1: [{ id: 'c01', shot: 'Sky', at: 0, len: 20, trimmed: true }], VO: [], FX: [], MU: [] } };
const Video: React.FC = () => <Edit data={[hook, end]} shots={shots} />;
setRootComponent(() => (
  <>
    <Composition id="Video" component={Video} durationInFrames={editDuration([hook, end])} fps={30} width={1920} height={1080} />
    <Composition id="Scene" component={Scene} durationInFrames={50} fps={30} width={1920} height={1080} />
  </>
));

let disk: Record<string, string>;
let root: HTMLElement;
const settle = (ms = 30) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });
const button = (name: string) => [...root.querySelectorAll('button')].find((b) => b.textContent === name || b.getAttribute('aria-label') === name)!;
const click = async (element: Element) => { fireEvent.click(element); await settle(); };
const key = async (name: string, options = {}) => { fireEvent.keyDown(document.body, { key: name, ...options }); await settle(); };
// jsdom has no PointerEvent.
const press = async (id: string) => {
  fireEvent(clip(id), new MouseEvent('pointerdown', { button: 0, bubbles: true }));
  fireEvent(window, new MouseEvent('pointerup'));
  await settle();
};
const clip = (id: string) => root.querySelector(`[data-clip="${id}"]`)!;
const saved = (): EditData => JSON.parse(disk['src/hook.edit.json']);

// One Studio for all tests, like a user would have. Each test leaves the edit as it was.
beforeAll(async () => {
  disk = { 'src/hook.edit.json': formatEdit(hook), 'src/end.edit.json': formatEdit(end) };
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (url.endsWith('/render/queue')) return Response.json({ jobs: [] });
    if (url.endsWith('/assets/list')) return Response.json({ entries: [] });
    if (url.endsWith('/timeline/overrides')) return Response.json({ overrides: {} });
    if (!url.endsWith('/edits')) return Response.json({}, { status: 404 });
    if (init?.method !== 'PUT') return Response.json({ files: Object.entries(disk).map(([file, text]) => ({ file, text })) });
    const { file, text } = JSON.parse(init.body as string);
    disk[file] = text;
    return Response.json({ ok: true });
  });
  root = document.body.appendChild(document.createElement('div'));
  await act(async () => { createStudioApp(root); });
  await settle(60);
});
afterEach(async () => {
  while (!(button('Undo') as HTMLButtonElement).disabled) await click(button('Undo'));
  expect(saved()).toEqual(hook);
});
afterAll(() => { root.remove(); });

describe('the Edit room', () => {
  it('opens for a composition that plays an edit, with its clips', () => {
    expect(root.querySelector('.edit-room')).not.toBeNull();
    expect(root.textContent).toContain('scene 0');
    expect(root.textContent).not.toContain('Copy render cmd');
    for (const id of ['Hook/c01', 'Hook/c02', 'Hook/s01']) expect(clip(id)).not.toBeNull();
  });

  it('splits at the playhead, deletes, and undoes both', async () => {
    await press('Hook/c01');
    await key('Home');
    await key('ArrowRight', { shiftKey: true });
    await key('s');
    expect(saved().tracks.V1.map((c) => [c.at, c.len])).toEqual([[0, 10], [10, 40], [50, 30]]);
    await key('Delete');
    expect(saved().tracks.V1.map((c) => c.at)).toEqual([10, 50]);
    await key('z', { metaKey: true });
    await key('z', { metaKey: true });
    expect(saved()).toEqual(hook);
  });

  it('closes the gap when asked to', async () => {
    await click(button('More'));
    await click([...root.querySelectorAll('button')].find((b) => b.textContent!.startsWith('Close gaps'))!);
    await press('Hook/c01');
    await key('Backspace');
    expect(saved().tracks.V1).toEqual([{ ...hook.tracks.V1[1], at: 0 }]);
    expect(saved().tracks.FX[0].at).toBe(0);
    await click([...root.querySelectorAll('button')].find((b) => b.textContent!.startsWith('Close gaps'))!);
    await click(button('More'));
  });

  it('changes a setting by typing it, and leaves the keys to the field meanwhile', async () => {
    await press('Hook/c02');
    await click(button('Settings'));
    const size = [...root.querySelectorAll('.er-settings label')].find((l) => l.textContent === 'Size')!.querySelector('input')!;
    fireEvent.keyDown(size, { key: 'Backspace' });
    expect(saved()).toEqual(hook);
    size.focus();
    fireEvent.change(size, { target: { value: '80' } });
    fireEvent.blur(size);
    await settle();
    expect(saved().tracks.V1[1]).toEqual({ ...hook.tracks.V1[1], scale: 80 });
  });

  it('goes to another section, to a shot, and back to the same place', async () => {
    await click(button('Hook'));
    await click([...root.querySelectorAll('.er-menu button')].find((b) => b.textContent!.startsWith('End'))!);
    expect(root.textContent).toContain('sky 0');
    fireEvent.click(button('Shots'));
    await settle(60);
    expect(window.location.hash).toBe('#Sky');
    expect(root.querySelector('.edit-room')).toBeNull();
    expect(root.querySelector('.shots-room')).not.toBeNull();
    fireEvent.click(button('Edit'));
    await settle(60);
    expect(root.querySelector('.edit-room .time')!.textContent).toContain('0:02:20');
  });
});
