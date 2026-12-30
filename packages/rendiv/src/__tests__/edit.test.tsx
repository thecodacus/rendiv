import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import React, { useContext } from 'react';
import { act, render } from '@testing-library/react';
import { Edit } from '../components/Edit';
import { editDuration } from '../edit-store';
import { useFrame } from '../hooks/use-frame';
import { TimelineContext } from '../context/TimelineContext';
import { CompositionContext, type CompositionConfig } from '../context/CompositionContext';
import { CompositionManagerContext } from '../context/CompositionManagerContext';
import { RendivEnvironmentContext } from '../context/RendivEnvironmentContext';
import { Sequence } from '../components/Sequence';
import { Composition } from '../components/Composition';
import type { EditClip, EditData, EditShots } from '../types/edit';

const config: CompositionConfig = { id: 'video', width: 1920, height: 1080, fps: 30, durationInFrames: 1000, defaultProps: {} };

const Counter: React.FC<{ label?: string }> = ({ label = 'shot' }) => {
  const { playing } = useContext(TimelineContext);
  return <div data-testid="shot">{`${label} ${useFrame()}${playing ? ' playing' : ''}`}</div>;
};

const shots: EditShots = {
  Count: { component: Counter, durationInFrames: 100 },
  Grow: { component: Counter, durationInFrames: ({ days }: { days: number }) => days * 10 },
  Broken: { component: () => { throw new Error('boom'); }, durationInFrames: 10 },
};

function edit(tracks: Partial<EditData['tracks']>, section = 'Hook'): EditData {
  return { section, tracks: { V2: [], V1: [], VO: [], FX: [], MU: [], ...tracks } };
}
const one = (clip: Partial<EditClip>): EditData => edit({ V1: [{ id: 'c01', at: 0, len: 50, ...clip }] });

function ui(data: EditData | EditData[], frame: number, environment: 'studio' | 'rendering' = 'studio', playing = false) {
  return (
    <CompositionContext.Provider value={config}>
      <RendivEnvironmentContext.Provider value={{ environment }}>
        <TimelineContext.Provider value={{ frame, playing, playingRef: { current: playing } }}>
          <Edit data={data} shots={shots} />
        </TimelineContext.Provider>
      </RendivEnvironmentContext.Provider>
    </CompositionContext.Provider>
  );
}
const texts = (el: HTMLElement) => [...el.querySelectorAll('[data-testid=shot]')].map((n) => n.textContent);
const w = window as unknown as Record<string, unknown>;

beforeEach(() => {
  for (const key of ['__RENDIV_EDITS__', '__RENDIV_EDIT_INFO__', '__RENDIV_AUDIO_SOURCES__']) delete w[key];
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
});
afterEach(() => vi.restoreAllMocks());

describe('Edit', () => {
  it('shows a shot only during its clip, counted from the clip', () => {
    const data = one({ shot: 'Count', at: 20, len: 30 });
    expect(texts(render(ui(data, 19)).container)).toEqual([]);
    expect(texts(render(ui(data, 20)).container)).toEqual(['shot 0']);
    expect(texts(render(ui(data, 49)).container)).toEqual(['shot 29']);
    expect(texts(render(ui(data, 50)).container)).toEqual([]);
  });

  it('skips the start of a shot and passes its props', () => {
    const data = one({ shot: 'Count', at: 20, in: 12, props: { label: 'hello' } });
    expect(texts(render(ui(data, 25)).container)).toEqual(['hello 17']);
  });

  it('plays a shot at another speed, counting skipped frames in the shot itself', () => {
    const data = one({ shot: 'Count', at: 10, in: 6, speed: 2 });
    expect(texts(render(ui(data, 15)).container)).toEqual(['shot 16']);
    expect(texts(render(ui(data, 59)).container)).toEqual(['shot 99']);
  });

  it('holds the last frame of a shot that is shorter than its clip', () => {
    expect(texts(render(ui(one({ shot: 'Count', len: 150 }), 140, 'studio', true)).container)).toEqual(['shot 99']);
    expect(texts(render(ui(one({ shot: 'Grow', props: { days: 3 } }), 40)).container)).toEqual(['shot 29']);
    expect(texts(render(ui(one({ shot: 'Grow', props: { days: 3 } }), 10, 'studio', true)).container)).toEqual(['shot 10 playing']);
  });

  it('puts V2 over V1', () => {
    const { container } = render(ui(edit({
      V2: [{ id: 'a', shot: 'Count', at: 0, len: 10, props: { label: 'over' } }],
      V1: [{ id: 'b', shot: 'Count', at: 0, len: 10, props: { label: 'under' } }],
    }), 0));
    const z = (label: string) => Number([...container.querySelectorAll<HTMLElement>('[data-rendiv-namepath]')]
      .find((el) => el.textContent?.startsWith(label))!.style.zIndex);
    expect(z('over')).toBeGreaterThan(z('under'));
  });

  it('applies size, place and opacity', () => {
    const { container } = render(ui(one({ shot: 'Count', scale: 50, x: 100, y: -20, opacity: 40 }), 0));
    const styles = [...container.querySelectorAll<HTMLElement>('div')].map((el) => el.style);
    const style = styles.find((s) => s.transform)!;
    expect(style.transform).toBe('translate(100px, -20px) scale(0.5)');
    expect(style.opacity).toBe('0.4');
  });

  it('applies the timeline changes made in the shot\'s own composition', () => {
    const Titled: React.FC = () => <Sequence name="Title" from={5}><Counter /></Sequence>;
    w.__RENDIV_TIMELINE_OVERRIDES__ = new Map([['Titled/Title[5]', { from: 15, durationInFrames: 10 }]]);
    const { container } = render(
      <CompositionContext.Provider value={config}>
        <TimelineContext.Provider value={{ frame: 116, playing: false, playingRef: { current: false } }}>
          <Edit data={one({ shot: 'Titled', at: 100, in: 2 })} shots={{ Titled: { component: Titled, durationInFrames: 90 } }} />
        </TimelineContext.Provider>
      </CompositionContext.Provider>,
    );
    delete w.__RENDIV_TIMELINE_OVERRIDES__;
    expect(texts(container)).toEqual(['shot 3']);
  });

  it('plays sections one after the other', () => {
    const data = [one({ shot: 'Count', len: 40 }), edit({ V1: [{ id: 'c01', shot: 'Count', at: 5, len: 10, props: { label: 'two' } }] }, 'Setup')];
    expect(editDuration(data)).toBe(55);
    expect(texts(render(ui(data, 39)).container)).toEqual(['shot 39']);
    expect(texts(render(ui(data, 44)).container)).toEqual([]);
    expect(texts(render(ui(data, 47)).container)).toEqual(['two 2']);
  });

  it('shows pictures and videos, loading them before their cut in the player only', () => {
    const data = edit({ V1: [{ id: 'a', file: 'shots/a b.PNG', at: 0, len: 10 }, { id: 'b', file: 'clip.mp4', at: 10, len: 10, in: 90 }] });
    const early = render(ui(data, 5)).container;
    expect(early.querySelector('img')!.getAttribute('src')).toBe('/shots/a b.PNG');
    expect(early.querySelector('video')!.getAttribute('src')).toBe('/clip.mp4');
    expect(render(ui(data, 5, 'rendering')).container.innerHTML).not.toContain('clip.mp4');
  });

  it('gives sounds to the renderer at their place, with skip, speed and volume', () => {
    render(ui(edit({ FX: [{ id: 's', file: 'pop.wav', at: 30, len: 8, in: 4, speed: 1.5, volume: 150 }] }), 30, 'rendering'));
    expect([...(w.__RENDIV_AUDIO_SOURCES__ as Map<string, unknown>).values()]).toEqual([
      { type: 'audio', src: '/pop.wav', startAtFrame: 30, durationInFrames: 8, startFrom: 4, volume: 1.5, playbackRate: 1.5 },
    ]);
  });

  it('does not ask a browser to play louder than 1', () => {
    const { container } = render(ui(edit({ MU: [{ id: 'm', file: 'music.mp3', at: 0, len: 8, volume: 150 }] }), 0));
    expect(container.querySelector('audio')!.volume).toBe(1);
  });

  it('shows a broken or unknown shot in its own place, but fails in a render', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const data = edit({ V1: [{ id: 'a', shot: 'Broken', at: 0, len: 10 }], V2: [{ id: 'b', shot: 'Count', at: 0, len: 10 }] });
    const { container } = render(ui(data, 0));
    expect(container.textContent).toContain('boom');
    expect(texts(container)).toEqual(['shot 0']);
    expect(render(ui(one({ shot: 'toString' }), 0)).container.textContent).toContain('no shot named "toString"');
    expect(() => render(ui(data, 0, 'rendering'))).toThrow('boom');
  });

  it('tells it once when the list of sections and the shots are written inline', () => {
    const data = one({ shot: 'Count' });
    const told = vi.fn();
    document.addEventListener('rendiv:edit-info', told);
    const inline = () => (
      <TimelineContext.Provider value={{ frame: 0, playing: false, playingRef: { current: false } }}>
        <Edit data={[data]} shots={{ Count: { component: Counter, durationInFrames: 100 } }} />
      </TimelineContext.Provider>
    );
    const { rerender } = render(inline());
    rerender(inline());
    rerender(inline());
    expect(told).toHaveBeenCalledTimes(1);
    document.removeEventListener('rendiv:edit-info', told);
  });

  it('gives a shot its default props under those of the clip, also to compute its length', () => {
    const own: EditShots = { Grow: { ...shots.Grow, defaultProps: { days: 2, label: 'day' } } };
    const at = (clip: Partial<EditClip>, frame: number) => texts(render(
      <TimelineContext.Provider value={{ frame, playing: false, playingRef: { current: false } }}>
        <Edit data={one({ shot: 'Grow', ...clip })} shots={own} />
      </TimelineContext.Provider>,
    ).container);
    expect(at({}, 40)).toEqual(['day 19']);
    expect(at({ props: { days: 3 } }, 40)).toEqual(['day 29']);
  });

  it('follows the live edit of the Studio and tells it what is on screen', () => {
    const data = one({ shot: 'Count' });
    const { container, unmount } = render(ui(data, 10));
    expect(w.__RENDIV_EDIT_INFO__).toEqual({ sections: [data], shots });

    const live = one({ shot: 'Count', at: 8, len: 60 });
    act(() => {
      w.__RENDIV_EDITS__ = new Map([['Hook', live]]);
      document.dispatchEvent(new CustomEvent('rendiv:edit-change'));
    });
    expect(texts(container)).toEqual(['shot 2']);
    expect(editDuration(data)).toBe(68);
    expect(w.__RENDIV_EDIT_INFO__).toEqual({ sections: [live], shots });

    unmount();
    expect(w.__RENDIV_EDIT_INFO__).toBeUndefined();
  });

  it('stays quiet when it is only a part of a composition', () => {
    const inner = one({ shot: 'Count' });
    render(
      <TimelineContext.Provider value={{ frame: 0, playing: false, playingRef: { current: false } }}>
        <Sequence><Edit data={inner} shots={shots} /></Sequence>
      </TimelineContext.Provider>,
    );
    expect(w.__RENDIV_EDIT_INFO__).toBeUndefined();
  });
});

describe('editDuration', () => {
  it('is the end of the last clip on any track, and at least one frame', () => {
    expect(editDuration(edit({ V1: [{ id: 'a', shot: 'Count', at: 0, len: 10 }], VO: [{ id: 'v', file: 'v.wav', at: 5, len: 30 }] }))).toBe(35);
    expect(editDuration(edit({}))).toBe(1);
  });
});

describe('Composition', () => {
  it('keeps its place when only its length changes', () => {
    const log: string[] = [];
    const manager = {
      compositions: [], currentCompositionId: null, setCurrentCompositionId: () => {}, inputProps: {},
      registerComposition: (c: { id: string; durationInFrames: number }) => log.push(`+${c.id} ${c.durationInFrames}`),
      unregisterComposition: (id: string) => log.push(`-${id}`),
    };
    const root = (id: string, frames: number) => (
      <CompositionManagerContext.Provider value={manager as never}>
        <Composition id={id} component={Counter} durationInFrames={frames} fps={30} width={10} height={10} />
      </CompositionManagerContext.Provider>
    );
    const { rerender, unmount } = render(root('A', 10));
    rerender(root('A', 20));
    rerender(root('B', 20));
    unmount();
    expect(log).toEqual(['+A 10', '+A 20', '-A', '+B 20', '-B']);
  });
});
