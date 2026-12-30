import { beforeEach, expect, it, vi } from 'vitest';
import { isDirty, SourceStore } from '../ui/shots/source-store';

const FILE = 'src/A.tsx';
let disk: string;
let answer: ((sent: { text: string; base: string }) => object) | null;
let store: SourceStore;
const now = () => store.get(FILE)!;

beforeEach(async () => {
  sessionStorage.clear();
  disk = 'one';
  answer = null;
  vi.stubGlobal('fetch', async (_url: string, init?: RequestInit) => {
    if (init?.method !== 'PUT') return Response.json({ text: disk });
    const sent = JSON.parse(init.body as string);
    if (answer) return Response.json(answer(sent));
    disk = sent.text;
    return Response.json({ text: disk, merged: false });
  });
  store = new SourceStore();
  await store.load(FILE);
});

it('saves, and can undo after that', async () => {
  store.edit(FILE, 'two');
  expect(isDirty(now())).toBe(true);
  expect(disk).toBe('one');
  await store.save(FILE);
  expect(disk).toBe('two');
  expect(isDirty(now())).toBe(false);
  store.undo(FILE);
  expect(now().text).toBe('one');
});

it('keeps a draft through a reload of the page', async () => {
  store.edit(FILE, 'draft');
  const next = new SourceStore();
  await next.load(FILE);
  expect(next.get(FILE)).toMatchObject({ text: 'draft', base: 'one' });
});

it('follows the file, with the text before one undo away', async () => {
  disk = 'from the agent';
  await store.load(FILE);
  expect(now().text).toBe('from the agent');
  store.undo(FILE);
  expect(now().text).toBe('one');
});

it('never replaces what was typed when the file changes', async () => {
  store.edit(FILE, 'mine');
  disk = 'theirs';
  await store.load(FILE);
  expect(now()).toMatchObject({ text: 'mine', base: 'one', changed: true });
});

it('asks when both changed the same lines, and keeps the other text one undo away', async () => {
  store.edit(FILE, 'mine');
  answer = () => ({ conflict: 'theirs' });
  await store.save(FILE);
  expect(now()).toMatchObject({ text: 'mine', conflict: 'theirs' });
  await store.pick(FILE, 'theirs');
  expect(now()).toMatchObject({ text: 'theirs', base: 'theirs' });
  expect(now().conflict).toBeUndefined();
  store.undo(FILE);
  expect(now().text).toBe('mine');
});

it('keeps what was typed while it was saving', async () => {
  store.edit(FILE, 'two');
  const saving = store.save(FILE);
  store.edit(FILE, 'two and more');
  await saving;
  expect(now()).toMatchObject({ text: 'two and more', base: 'two' });
});

it('says what is wrong instead of saving a mistake', async () => {
  store.edit(FILE, 'on(');
  answer = () => ({ mistake: { message: 'Unexpected end', line: 1 } });
  await store.save(FILE);
  expect(now()).toMatchObject({ text: 'on(', base: 'one', mistake: { line: 1 } });
});
