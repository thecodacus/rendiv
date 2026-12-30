import { describe, it, expect } from 'vitest';
import { memo } from 'react';
import { shotsFrom } from '../shots-from';

const A = () => null;
const B = () => null;

describe('shotsFrom', () => {
  it('takes files that export a length, named after the file, with their takes', () => {
    const length = ({ days }: { days: number }) => days;
    const Memo = memo(A);
    expect(shotsFrom({
      './Counter.tsx': { Counter: A, durationInFrames: length, defaultProps: { days: 3 } },
      './Counter.take2.tsx': { Counter: B, durationInFrames: 20 },
      './hook/0a_Hammers.tsx': { Hammers: Memo, durationInFrames: 30, SIZE: 4 },
      './Plain.tsx': { default: A, durationInFrames: 5 },
      './Space.tsx': { Space: A, INK: '#fff' },
    })).toEqual({
      Counter: { component: A, durationInFrames: length, defaultProps: { days: 3 } },
      'Counter.take2': { component: B, durationInFrames: 20 },
      '0a_Hammers': { component: Memo, durationInFrames: 30 },
      Plain: { component: A, durationInFrames: 5 },
    });
  });

  it('prefers the component named like the file', () => {
    expect(shotsFrom({ './A.take2.tsx': { Helper: B, A, durationInFrames: 1 } })['A.take2'].component).toBe(A);
  });

  it('says what is wrong with a file', () => {
    expect(() => shotsFrom({ './X.tsx': { durationInFrames: 1 } })).toThrow('./X.tsx exports durationInFrames, but no component');
    expect(() => shotsFrom({ './X.tsx': { A, B, durationInFrames: 1 } })).toThrow('none is named like the file');
    expect(() => shotsFrom({ './A.tsx': { A, durationInFrames: 1 }, './b/A.tsx': { A, durationInFrames: 1 } })).toThrow('Two shots are named "A"');
  });
});
