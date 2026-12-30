import { describe, it, expect } from 'vitest';
import type { CompositionEntry, EditData, EditShots } from '@rendiv/core';
import { placeSections } from '../ui/edit/sections';
import { baseName, briefOf, clipFor, describeShot, groupShots, placeForNew, shotClips, takesOf } from '../ui/shots/shots';

const empty = { V2: [], V1: [], VO: [], FX: [], MU: [] };
const edits: EditData[] = [
  { section: 'Hook', tracks: { ...empty, V1: [{ id: 'c01', shot: 'Rain', at: 0, len: 50 }, { id: 'c02', shot: 'Sun.take2', at: 50, len: 30, speed: 2 }] } },
  { section: 'End', tracks: { ...empty, V1: [{ id: 'c01', shot: 'Rain', at: 0, len: 20 }], V2: [{ id: 'c02', file: 'a.mp4', at: 0, len: 10 }] } },
];
const sections = placeSections(edits);
const clips = shotClips(sections);
const None = () => null;
const shot = { component: None, durationInFrames: 50 };
const shots: EditShots = { Rain: shot, Sun: shot, 'Sun.take2': shot, Snow: shot };
const config = { id: 'Video', width: 1920, height: 1080, fps: 30, durationInFrames: 100, defaultProps: {} };
const composition = (id: string, group: string | null) => ({ ...config, id, group, component: None, type: 'composition' }) as unknown as CompositionEntry;

describe('takes', () => {
  it('belong to the shot they are named after, in order', () => {
    expect(baseName('Sun.take12')).toBe('Sun');
    expect(baseName('Sun.take')).toBe('Sun.take');
    expect(takesOf('Sun.take2', ['Sun.take10', 'Sun.take2', 'Sunny', 'Sun'])).toEqual(['Sun', 'Sun.take2', 'Sun.take10']);
  });
});

describe('the clip to open for a shot', () => {
  it('is the open one, else the one at the playhead, else the first', () => {
    const at = (open: { section: string; id: string } | null, frame: number) => clipFor(clips, 'Rain', open, frame)?.start;
    expect(at({ section: 'End', id: 'c01' }, 0)).toBe(80);
    expect(at(null, 85)).toBe(80);
    expect(at(null, 60)).toBe(0);
    expect(at({ section: 'Hook', id: 'c02' }, 0)).toBe(0);
  });

  it('is found by another take of the shot, too', () => {
    expect(clipFor(clips, 'Sun', null, 0)?.clip.id).toBe('c02');
    expect(clipFor(clips, 'Snow', null, 0)).toBeUndefined();
  });
});

it('lists every shot once in its section, then the unused ones, then all other compositions', () => {
  const groups = groupShots(sections, shots, [composition('Video', null), composition('Old', null), composition('Test', 'Lab')], 'Video', config);
  expect(groups.map((g) => [g.name, g.rows.map((r) => r.label)])).toEqual([
    ['Hook', ['Rain', 'Sun']], ['End', ['Rain']], ['Not in the video', ['Snow']], ['Compositions', ['Old']], ['Lab', ['Test']],
  ]);
});

it('puts a new shot over the open one, or at the end when something lies there', () => {
  expect(placeForNew(clips[1])).toEqual({ track: 'V2', at: 50, len: 30 });
  expect(placeForNew(clips[2])).toEqual({ track: 'V1', at: 20, len: 90 });
});

it('tells the agent what is on screen', () => {
  const text = describeShot({
    name: 'Sun.take2', file: 'src/Sun.take2.tsx', takes: ['Sun', 'Sun.take2'], registered: false, config, length: 50, props: { size: 3 }, open: clips[1],
    editFile: 'src/hook.edit.json', words: 'it rains', frame: 12,
  });
  for (const part of ['src/Sun.take2.tsx', 'Takes: Sun, Sun.take2', 'c02 on track V1 of section "Hook" in src/hook.edit.json', '2x speed', '{"size":3}', '"it rains"', 'frame 12']) {
    expect(text).toContain(part);
  }
});

it('takes the first comment of a file as what the shot is about', () => {
  expect(briefOf('import a;\n/**\n * Rain falls,\n * then stops.\n */\nexport')).toBe('Rain falls, then stops.');
  expect(briefOf('/** A helper. */\nconst x = 1;\n/** The shot. */\nexport const y = 2;')).toBe('The shot.');
  expect(briefOf('// no')).toBe('');
});
