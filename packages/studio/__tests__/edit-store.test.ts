import { describe, it, expect, beforeEach, vi } from 'vitest';
import type { EditClip, EditData } from '@rendiv/core';
import { EditStore } from '../ui/edit/edit-store';
import { formatEdit, parseEdit } from '../ui/edit/format';

const edit = (section: string, V1: EditClip[] = []): EditData => ({ section, tracks: { V2: [], V1, VO: [], FX: [], MU: [] } });
const at = (n: number): EditData => edit('Hook', [{ id: 'c01', shot: 'A', at: n, len: 10 }]);

/** Files on disk, behind the same API as the studio server. */
let disk: Record<string, string>;
let puts: string[];
let offline: boolean;

beforeEach(() => {
  disk = { 'src/hook.edit.json': formatEdit(at(0)), 'src/setup.edit.json': formatEdit(edit('Setup')) };
  puts = [];
  offline = false;
  delete (window as unknown as Record<string, unknown>).__RENDIV_EDITS__;
  vi.stubGlobal('fetch', async (_url: string, init?: RequestInit) => {
    if (offline) throw new Error('no connection');
    if (!init) return Response.json({ files: Object.entries(disk).map(([file, text]) => ({ file, text })) });
    const { file, text, base } = JSON.parse(init.body as string);
    if (disk[file] !== base) return Response.json({ text: disk[file] }, { status: 409 });
    disk[file] = text;
    puts.push(file);
    return Response.json({ ok: true });
  });
});

async function loaded(): Promise<EditStore> {
  const store = new EditStore();
  await store.load();
  return store;
}
const shown = () => ((window as unknown as Record<string, unknown>).__RENDIV_EDITS__ as Map<string, EditData>).get('Hook')!.tracks.V1[0].at;
const onDisk = () => parseEdit(disk['src/hook.edit.json']).tracks.V1[0].at;

describe('edit file format', () => {
  it('writes one line per clip and reads back the same edit', () => {
    const data = edit('Hook "1"', [{ id: 'a', shot: 'A', at: 0, len: 5, props: { n: [1, 2] } }, { id: 'b', file: 'x.mp4', at: 5, len: 5, in: undefined }]);
    const text = formatEdit(data);
    expect(text).toContain('\n      {"id": "a", "shot": "A", "at": 0, "len": 5, "props": {"n":[1,2]}},\n      {"id": "b", "file": "x.mp4", "at": 5, "len": 5}\n    ],');
    expect(parseEdit(text)).toEqual(JSON.parse(JSON.stringify(data)));
    expect(formatEdit(parseEdit(text))).toBe(text);
  });

  it('says what is missing', () => {
    expect(() => parseEdit('{"tracks": {}}')).toThrow('"section" is missing');
    expect(() => parseEdit('{"section": "Hook", "tracks": {"V2": []}}')).toThrow('track "V1" is missing');
  });
});

describe('EditStore', () => {
  it('shows a change at once and saves only its own file', async () => {
    const store = await loaded();
    const events = vi.fn();
    document.addEventListener('rendiv:edit-change', events);
    store.change(at(20));
    expect(shown()).toBe(20);
    expect(events).toHaveBeenCalledTimes(1);
    await store.saved();
    expect(onDisk()).toBe(20);
    expect(puts).toEqual(['src/hook.edit.json']);
    document.removeEventListener('rendiv:edit-change', events);
  });

  it('undoes and redoes, on screen and on disk', async () => {
    const store = await loaded();
    store.change(at(20));
    store.change(at(40));
    store.undo();
    expect(shown()).toBe(20);
    store.undo();
    await store.saved();
    expect([shown(), onDisk()]).toEqual([0, 0]);
    store.undo();
    store.redo();
    store.redo();
    store.redo();
    await store.saved();
    expect([shown(), onDisk()]).toEqual([40, 40]);
    store.undo();
    store.change(at(99));
    expect(store.getState().future).toEqual([]);
  });

  it('takes a change from outside as one undo step', async () => {
    const store = await loaded();
    store.change(at(20));
    await store.saved();
    disk['src/hook.edit.json'] = formatEdit(at(50));
    store.outsideChange('src/hook.edit.json', disk['src/hook.edit.json']);
    expect(shown()).toBe(50);
    store.undo();
    await store.saved();
    expect([shown(), onDisk()]).toEqual([20, 20]);
  });

  it('never writes over a change it has not seen, and keeps the user\'s own one for undo', async () => {
    const store = await loaded();
    disk['src/hook.edit.json'] = formatEdit(at(50));
    store.change(at(20));
    await store.saved();
    expect([shown(), onDisk()]).toEqual([50, 50]);
    store.undo();
    await store.saved();
    expect([shown(), onDisk()]).toEqual([20, 20]);
  });

  it('keeps the edit on screen while a file has a mistake, and recovers', async () => {
    const store = await loaded();
    store.outsideChange('src/hook.edit.json', '{"section":');
    expect(shown()).toBe(0);
    expect(store.getState().problem).toContain('src/hook.edit.json has a mistake');
    store.outsideChange('src/hook.edit.json', formatEdit(at(7)));
    expect(shown()).toBe(7);
    expect(store.getState().problem).toBeNull();
  });

  it('reports a failed save and writes everything with the next one', async () => {
    const store = await loaded();
    offline = true;
    store.change(at(20));
    await store.saved();
    expect(store.getState().problem).toContain('could not be saved: no connection');
    offline = false;
    store.change(at(30));
    await store.saved();
    expect(onDisk()).toBe(30);
    expect(store.getState().problem).toBeNull();
  });

  it('does not rewrite a file that only has another layout', async () => {
    disk['src/setup.edit.json'] = JSON.stringify(edit('Setup'));
    const store = await loaded();
    store.change(at(20));
    await store.saved();
    expect(puts).toEqual(['src/hook.edit.json']);
  });

  it('warns about two files with one name and about an edit without a file', async () => {
    disk['src/copy.edit.json'] = disk['src/hook.edit.json'];
    expect((await loaded()).getState().problem).toContain('both named "Hook"');
    delete disk['src/copy.edit.json'];
    const store = await loaded();
    store.change(edit('Inline', []));
    await store.saved();
    expect(store.getState().problem).toContain('"Inline" does not come from a .edit.json file');
  });

  it('shows a drag without saving it, as one undo step at the end', async () => {
    const store = await loaded();
    const from = store.getState().edits;
    expect(store.preview(from, at(5))).toBe(true);
    expect(store.preview(from, at(6))).toBe(true);
    expect(shown()).toBe(6);
    await store.saved();
    expect([onDisk(), store.getState().past.length]).toEqual([0, 0]);
    store.change(at(6));
    await store.saved();
    expect([shown(), onDisk(), store.getState().past.length]).toEqual([6, 6, 1]);
    store.undo();
    expect(shown()).toBe(0);
  });

  it('drops an unfinished drag when it ends without a change or the file changes', async () => {
    const store = await loaded();
    const from = store.getState().edits;
    store.preview(from, at(5));
    store.endPreview();
    expect(store.getState().edits).toBe(from);
    store.preview(from, at(5));
    store.outsideChange('src/hook.edit.json', formatEdit(at(50)));
    expect(store.preview(from, at(8))).toBe(false);
    expect(shown()).toBe(50);
    store.undo();
    expect(shown()).toBe(0);
  });

  it('has nothing to do in a project without edit files', async () => {
    disk = {};
    const store = await loaded();
    expect(store.getState()).toMatchObject({ past: [], problem: null });
    expect(store.getState().edits.size).toBe(0);
  });
});
