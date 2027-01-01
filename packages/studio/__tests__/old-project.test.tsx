import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import React from 'react';
import { act } from '@testing-library/react';
import { Composition, Folder, Sequence, setRootComponent, useFrame } from '@rendiv/core';
import { createStudioApp } from '../ui/StudioApp';

// A project from before edit files: compositions, folders, sequences and saved timeline changes.
const Scene: React.FC = () => <div>{`frame ${useFrame()}`}</div>;
const Video: React.FC = () => (
  <>
    <Sequence name="Intro" durationInFrames={40}><Scene /></Sequence>
    <Sequence name="Main" from={40} durationInFrames={60}><Scene /></Sequence>
  </>
);
setRootComponent(() => (
  <>
    <Composition id="Video" component={Video} durationInFrames={100} fps={30} width={1920} height={1080} />
    <Folder name="Shots">
      <Composition id="Scene" component={Scene} durationInFrames={50} fps={30} width={1920} height={1080} />
    </Folder>
  </>
));

const OVERRIDES = { 'Video/Main[40]': { from: 50, durationInFrames: 50 } };
let requests: string[];
let root: HTMLElement;

beforeEach(async () => {
  requests = [];
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    requests.push(`${init?.method ?? 'GET'} ${url}`);
    if (url.endsWith('/timeline/overrides')) return Response.json({ overrides: OVERRIDES });
    if (url.endsWith('/render/queue')) return Response.json({ jobs: [] });
    if (url.endsWith('/assets/list')) return Response.json({ entries: [] });
    if (url.endsWith('/edits')) return Response.json({ files: [] });
    return Response.json({}, { status: 404 });
  });
  root = document.body.appendChild(document.createElement('div'));
  await act(async () => { createStudioApp(root); });
  await act(async () => { await new Promise((r) => setTimeout(r, 50)); });
});
afterEach(() => { root.remove(); });

describe('a project without an edit file', () => {
  it('opens in the Shots room, with its folders and layers, and has no Edit room', () => {
    const text = root.textContent!;
    for (const part of ['Export', 'Tracks', 'Tree', 'Compositions', 'Video', 'Shots', 'Intro', 'Main', 'frame 0']) expect(text).toContain(part);
    expect(root.querySelector('.shots-room')).not.toBeNull();
    expect([...root.querySelectorAll('button')].map((b) => b.textContent)).not.toContain('Edit');
  });

  it('keeps its timeline changes and writes nothing', async () => {
    await act(async () => { await new Promise((r) => setTimeout(r, 700)); });
    const w = window as unknown as Record<string, unknown>;
    expect(Object.fromEntries(w.__RENDIV_TIMELINE_OVERRIDES__ as Map<string, unknown>)).toEqual(OVERRIDES);
    expect(requests.filter((r) => !r.startsWith('GET'))).toEqual([]);
  });
});
