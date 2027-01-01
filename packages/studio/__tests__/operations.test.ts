import { describe, it, expect } from 'vitest';
import type { EditClip, EditData } from '@rendiv/core';
import * as op from '../ui/edit/operations';

// A 100-frame shot, a video clip, a gap and another shot. The voice runs under all of it.
const base: EditData = {
  section: 'Hook',
  tracks: {
    V2: [],
    V1: [
      { id: 'c01', shot: 'A', at: 0, len: 100 },
      { id: 'c02', file: 'clip.mp4', at: 100, len: 50, in: 30 },
      { id: 'c03', shot: 'B', at: 170, len: 40 },
    ],
    VO: [{ id: 'v01', file: 'vo.wav', at: 0, len: 210 }],
    FX: [{ id: 's01', file: 'pop.wav', at: 120, len: 8, with: 'c02' }, { id: 's02', file: 'pop.wav', at: 175, len: 8 }],
    MU: [{ id: 'm01', file: 'music.mp3', at: 0, len: 210 }],
  },
};
const get = (edit: EditData, id: string): EditClip => op.findClip(edit, id)!.clip;
const row = (edit: EditData, track: 'V1' | 'V2' | 'VO' | 'FX' | 'MU' = 'V1') => edit.tracks[track].map((c) => `${c.id} ${c.at}-${op.endOf(c)}`);

describe('move', () => {
  it('takes its sounds along and leaves the rest', () => {
    const edit = op.moveClip(base, 'c02', 110, 'V1');
    expect(row(edit)).toEqual(['c01 0-100', 'c02 110-160', 'c03 170-210']);
    expect(row(edit, 'FX')).toEqual(['s01 130-138', 's02 175-183']);
    expect(row(base)[1]).toBe('c02 100-150');
  });

  it('cuts away what it covers', () => {
    const edit = op.moveClip(base, 'c03', 80, 'V1');
    expect(row(edit)).toEqual(['c01 0-80', 'c03 80-120', 'c02 120-150']);
    expect(get(edit, 'c01').trimmed).toBe(true);
    expect(get(edit, 'c02').in).toBe(50);
    expect(get(edit, 'c02')).not.toHaveProperty('trimmed');
  });

  it('cuts a clip in two when it lands inside, and removes one it covers with its sounds', () => {
    const inside = op.moveClip(base, 'c03', 20, 'V1');
    expect(row(inside)).toEqual(['c01 0-20', 'c03 20-60', 'c04 60-100', 'c02 100-150']);
    expect(get(inside, 'c04')).toMatchObject({ shot: 'A', in: 60, trimmed: true });
    const over = op.moveClip(base, 'c01', 90, 'V1');
    expect(row(over)).toEqual(['c01 90-190', 'c03 190-210']);
    expect(row(over, 'FX')).toEqual(['s02 175-183']);
  });

  it('can lie over the others on V2, and never starts before the section', () => {
    const edit = op.moveClip(base, 'c02', -40, 'V2');
    expect(row(edit, 'V2')).toEqual(['c02 0-50']);
    expect(row(edit)).toEqual(['c01 0-100', 'c03 170-210']);
  });

  it('attaches a sound to the picture it lands on', () => {
    expect(get(op.moveClip(base, 's01', 20, 'FX'), 's01').with).toBe('c01');
    expect(get(op.moveClip(base, 's01', 155, 'FX'), 's01')).not.toHaveProperty('with');
    expect(get(op.addClip(base, 'FX', { id: 's03', file: 'a.wav', at: 180, len: 5 }), 's03').with).toBe('c03');
  });

  it('lets sound effects lie over each other', () => {
    expect(row(op.moveClip(base, 's02', 122, 'FX'), 'FX')).toEqual(['s01 120-128', 's02 122-130']);
  });
});

describe('trim', () => {
  it('moves the left edge and skips the same amount of the source', () => {
    expect(get(op.trimStart(base, 'c02', 110), 'c02')).toMatchObject({ at: 110, len: 40, in: 40 });
    expect(get(op.trimStart(base, 'c02', 80), 'c02')).toMatchObject({ at: 80, len: 70, in: 10 });
  });

  it('stops at the start of the source and at a shortest length', () => {
    expect(get(op.trimStart(base, 'c02', 0), 'c02')).toMatchObject({ at: 70, len: 80 });
    expect(get(op.trimStart(base, 'c02', 0), 'c02')).not.toHaveProperty('in');
    expect(op.trimStart(base, 'c01', -10)).toBe(base);
    expect(get(op.trimStart(base, 'c02', 149), 'c02').len).toBe(op.MIN_LENGTH);
    expect(get(op.trimEnd(base, 'c02', 0), 'c02').len).toBe(op.MIN_LENGTH);
  });

  it('moves the right edge, up to the end of the file', () => {
    expect(get(op.trimEnd(base, 'c02', 160), 'c02')).toMatchObject({ at: 100, len: 60, in: 30 });
    expect(get(op.trimEnd(base, 'c02', 500, false, 95), 'c02').len).toBe(65);
    expect(get(op.trimEnd(base, 'c01', 60), 'c01')).toMatchObject({ len: 60, trimmed: true });
  });

  it('counts skipped frames at the speed of the clip', () => {
    const fast = op.changeClip(base, 'c02', { speed: 2 });
    expect(get(op.trimStart(fast, 'c02', 110), 'c02').in).toBe(50);
    expect(get(op.trimStart(fast, 'c02', 0), 'c02')).toMatchObject({ at: 85 });
    expect(get(op.trimEnd(fast, 'c02', 500, false, 95), 'c02').len).toBe(32);
  });

  it('gives a still image no skip', () => {
    const edit = op.addClip(base, 'V2', { id: 'c09', file: 'a.png', at: 50, len: 30 });
    expect(get(op.trimStart(edit, 'c09', 20), 'c09')).toEqual({ id: 'c09', file: 'a.png', at: 20, len: 60 });
  });

  it('closes the gap when asked, but not in voice and music', () => {
    const right = op.trimEnd(base, 'c01', 60, true);
    expect(row(right)).toEqual(['c01 0-60', 'c02 60-110', 'c03 130-170']);
    expect(row(right, 'FX')).toEqual(['s01 80-88', 's02 135-143']);
    expect([...row(right, 'VO'), ...row(right, 'MU')]).toEqual(['v01 0-210', 'm01 0-210']);
    const left = op.trimStart(base, 'c02', 110, true);
    expect(row(left)).toEqual(['c01 0-100', 'c02 100-140', 'c03 160-200']);
    expect(get(left, 'c02').in).toBe(40);
  });
});

describe('split', () => {
  it('makes two clips that play the same as before', () => {
    const edit = op.splitClip(base, 'c02', 110);
    expect(row(edit)).toEqual(['c01 0-100', 'c02 100-110', 'c04 110-150', 'c03 170-210']);
    expect(get(edit, 'c04').in).toBe(40);
    expect(get(edit, 's01').with).toBe('c04');
    expect(get(op.splitClip(op.changeClip(base, 'c01', { speed: 1.5 }), 'c01', 11), 'c04').in).toBe(17);
  });

  it('leaves the way in to the left part and the way out to the right part', () => {
    const edit = op.splitClip(op.changeClip(base, 'c02', { enter: 'fade', fadeOut: 8 }), 'c02', 110);
    expect(get(edit, 'c02')).toMatchObject({ enter: 'fade' });
    expect(get(edit, 'c02').fadeOut).toBeUndefined();
    expect(get(edit, 'c04')).toMatchObject({ fadeOut: 8 });
    expect(get(edit, 'c04').enter).toBeUndefined();
    expect('enter' in get(op.changeClip(edit, 'c02', { enter: undefined }), 'c02')).toBe(false);
  });

  it('does nothing at or outside the edges', () => {
    for (const frame of [99, 100, 150, 151]) expect(op.splitClip(base, 'c02', frame)).toBe(base);
    expect(op.splitClip(base, 'nope', 10)).toBe(base);
  });
});

describe('remove', () => {
  it('leaves a gap, or closes it', () => {
    const gap = op.removeClip(base, 'c02');
    expect(row(gap)).toEqual(['c01 0-100', 'c03 170-210']);
    expect(row(gap, 'FX')).toEqual(['s02 175-183']);
    const closed = op.removeClip(base, 'c02', true);
    expect(row(closed)).toEqual(['c01 0-100', 'c03 120-160']);
    expect(row(closed, 'VO')).toEqual(['v01 0-210']);
  });

  it('does not move pictures when a sound goes', () => {
    expect(row(op.removeClip(base, 's02', true))).toEqual(row(base));
  });
});

describe('a shot that grew', () => {
  it('makes room: everything later moves, the voice pauses, the music goes on', () => {
    const edit = op.makeRoom(base, 'c01', 120);
    expect(row(edit)).toEqual(['c01 0-120', 'c02 120-170', 'c03 190-230']);
    expect(row(edit, 'VO')).toEqual(['v01 0-100', 'v02 120-230']);
    expect(get(edit, 'v02').in).toBe(100);
    expect(row(edit, 'FX')).toEqual(['s01 140-148', 's02 195-203']);
    expect(row(edit, 'MU')).toEqual(['m01 0-210']);
    expect(get(edit, 'c01')).not.toHaveProperty('trimmed');
  });

  it('or keeps the cut', () => {
    expect(get(op.keepCut(base, 'c01'), 'c01')).toEqual({ id: 'c01', shot: 'A', at: 0, len: 100, trimmed: true });
  });

  it('knows how long the clip would have to be', () => {
    expect(op.ownLength({ id: 'x', at: 0, len: 10, in: 20, speed: 2 }, 101)).toBe(41);
  });
});

describe('settings', () => {
  it('leaves defaults out and cuts by a new length', () => {
    const edit = op.changeClip(op.changeClip(base, 'c01', { scale: 80, opacity: 50 }), 'c01', { scale: 100 });
    expect(get(edit, 'c01')).toEqual({ id: 'c01', shot: 'A', at: 0, len: 100, opacity: 50 });
    const longer = op.changeClip(base, 'c01', { len: 120 });
    expect(row(longer)).toEqual(['c01 0-120', 'c02 120-150', 'c03 170-210']);
    expect(get(longer, 'c01').trimmed).toBe(true);
  });
});

describe('add', () => {
  it('gives new clips a free id and a place', () => {
    expect([op.newId(base, 'V1'), op.newId(base, 'VO'), op.newId(base, 'FX')]).toEqual(['c04', 'v02', 's03']);
    const edit = op.addClip(base, 'V1', { id: 'c04', shot: 'C', at: 140, len: 40 });
    expect(row(edit)).toEqual(['c01 0-100', 'c02 100-140', 'c04 140-180', 'c03 180-210']);
  });
});

describe('snap', () => {
  it('catches the nearest point with the start or the end of a clip', () => {
    expect(op.snap(97, [0, 100, 102], 7)).toEqual({ frame: 100, point: 100 });
    expect(op.snap(52, [100], 7, 50)).toEqual({ frame: 50, point: 100 });
    expect(op.snap(90, [100], 7)).toBeNull();
  });
});
