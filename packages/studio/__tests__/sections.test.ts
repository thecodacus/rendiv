import { describe, it, expect } from 'vitest';
import type { EditData } from '@rendiv/core';
import { zoomView } from '../ui/edit/EditTimeline';
import { placeSections, placeWords, sectionAt, shotLength, timecode, totalLength } from '../ui/edit/sections';

const edit = (section: string, tracks: Partial<EditData['tracks']>): EditData =>
  ({ section, tracks: { V2: [], V1: [], VO: [], FX: [], MU: [], ...tracks } });

describe('sections', () => {
  const sections = placeSections([
    edit('Hook', { V1: [{ id: 'c01', shot: 'A', at: 0, len: 100 }] }),
    edit('End', { VO: [{ id: 'v01', file: 'v.mp3', words: 'v.json', at: 10, len: 60, in: 30 }] }),
  ]);

  it('play one after the other', () => {
    expect(sections.map((s) => [s.start, s.length])).toEqual([[0, 100], [100, 70]]);
    expect(totalLength(sections)).toBe(170);
    expect([0, 99, 100, 500].map((f) => sectionAt(sections, f).edit.section)).toEqual(['Hook', 'Hook', 'End', 'End']);
  });

  it('place the words that are heard after cutting the voice', () => {
    const words = new Map([['v.json', [
      { text: 'gone', start: 0.5, end: 0.9 }, { text: 'first', start: 1, end: 1.2 },
      { text: 'last', start: 2.9, end: 3 }, { text: 'cut', start: 3, end: 4 },
    ]]]);
    expect(placeWords(sections, words, 30).map((w) => [w.text, w.at])).toEqual([['first', 110], ['last', 167]]);
  });
});

it('takes the length of a shot from its props when it is a function', () => {
  const Shot = () => null;
  const shots = { Count: { component: Shot, durationInFrames: ({ days = 2 }: { days?: number }) => days * 10 } };
  expect(shotLength(shots, { shot: 'Count' })).toBe(20);
  expect(shotLength(shots, { shot: 'Count', props: { days: 5 } })).toBe(50);
  expect(shotLength(shots, { shot: 'Other' })).toBeUndefined();
});

it('writes times as minutes, seconds and frames', () => {
  expect(timecode(0, 30)).toBe('0:00:00');
  expect(timecode(1999, 30)).toBe('1:06:19');
  expect(timecode(1999, 30, false)).toBe('1:06');
});

it('zooms around a point, never past the start or closer than two seconds', () => {
  expect(zoomView([0, 1000], 500, 500, 2000)).toEqual([250, 750]);
  expect(zoomView([0, 1000], 2000, 100, 2000)).toEqual([0, 2000]);
  expect(zoomView([100, 1100], 1, 600, 2000)).toEqual([570, 630]);
});
