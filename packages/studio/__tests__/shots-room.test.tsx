import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from 'vitest';
import React from 'react';
import { act, fireEvent } from '@testing-library/react';
import { Composition, Edit, editDuration, setRootComponent, useFrame, type EditData, type EditShots } from '@rendiv/core';
import { createStudioApp } from '../ui/StudioApp';
import { formatEdit } from '../ui/edit/format';

const Scene: React.FC = () => <div>{`scene ${useFrame()}`}</div>;
const Sky: React.FC = () => <div>{`sky ${useFrame()}`}</div>;
const Dusk: React.FC = () => <div>{`dusk ${useFrame()}`}</div>;
const Lamp: React.FC<{ glow: number; label: string }> = ({ glow, label }) => <div>{`lamp ${label} ${glow}`}</div>;
const shots: EditShots = {
  Scene: { component: Scene, durationInFrames: 50 },
  Sky: { component: Sky, durationInFrames: 30 },
  'Sky.take2': { component: Dusk, durationInFrames: 30 },
  Lamp: { component: Lamp, durationInFrames: 40, defaultProps: { glow: 5, label: 'warm' } },
};
const hook: EditData = {
  section: 'Hook',
  tracks: {
    V2: [],
    V1: [{ id: 'c01', shot: 'Scene', at: 0, len: 50 }, { id: 'c02', shot: 'Sky', at: 50, len: 30 }, { id: 'c03', shot: 'Lamp', at: 80, len: 40 }],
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
  window.location.hash = 'Sky';
  root = document.body.appendChild(document.createElement('div'));
  await act(async () => { createStudioApp(root); });
  await settle(60);
});
afterEach(async () => {
  while (!(button('Undo') as HTMLButtonElement).disabled) await click(button('Undo'));
  expect(saved()).toEqual(hook);
});
afterAll(() => { root.remove(); });

const picture = () => root.querySelector('.er-view')!.textContent!;
const row = (name: string) => [...root.querySelectorAll('.sr-list .shot')].find((b) => b.textContent === name)!;
const tab = (name: string) => click([...root.querySelectorAll('[role=tab]')].find((b) => b.textContent === name)!);

describe('the Shots room', () => {
  it('opens a shot of the edit from the address, also one that is no composition', () => {
    expect(root.querySelector('.shots-room')).not.toBeNull();
    expect(picture()).toContain('sky 0');
    expect([...root.querySelectorAll('.sr-list .shot')].map((b) => b.textContent)).toEqual(['Scene', 'Sky', 'Lamp']);
    expect(clip('Hook/c02')).not.toBeNull();
  });

  it('switches the take in the clip, with undo', async () => {
    await click(button('Take 2'));
    expect(saved().tracks.V1[1].shot).toBe('Sky.take2');
    expect(picture()).toContain('dusk 0');
    expect(window.location.hash).toBe('#Sky.take2');
    await click(button('Undo'));
    expect(picture()).toContain('sky 0');
    expect(window.location.hash).toBe('#Sky');
  });

  it('keeps the frame between the rooms', async () => {
    await key('ArrowRight', { shiftKey: true });
    expect(picture()).toContain('sky 10');
    await click(button('Edit'));
    await settle(60);
    expect(root.querySelector('.edit-room .time')!.textContent).toContain('0:02:00');
    await click(button('Shots'));
    await settle(60);
    expect(picture()).toContain('sky 10');
  });

  it('saves changed props in the clip, only what differs, with undo', async () => {
    await click(row('Lamp'));
    await tab('Props');
    const field = root.querySelector<HTMLInputElement>('.props .words')!;
    field.focus();
    fireEvent.change(field, { target: { value: 'cold' } });
    fireEvent.blur(field);
    await settle();
    expect(saved().tracks.V1[2].props).toEqual({ label: 'cold' });
    expect(picture()).toContain('lamp cold 5');
    await click(button('Undo'));
    expect(picture()).toContain('lamp warm 5');
    await tab('Ask');
  });

  it('plays a shot by itself, with its layers', async () => {
    await click(row('Scene'));
    await click(button('More'));
    await click([...root.querySelectorAll('.er-menu button')].find((b) => b.textContent!.startsWith('Layers'))!);
    expect(root.querySelector('.sr-layers')).not.toBeNull();
    expect(picture()).toContain('scene 0');
    await click([...root.querySelectorAll('.er-menu button')].find((b) => b.textContent!.startsWith('Layers'))!);
    expect(root.querySelector('.sr-layers')).toBeNull();
    await click(button('More'));
  });
});
