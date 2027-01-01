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
import { Audio } from '../components/Audio';
import { getPendingHoldCount } from '../delay-render';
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
  Loud: { component: () => <Sequence from={10}><Audio src="/ding.wav" /></Sequence>, durationInFrames: 40 },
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
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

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

const sounds = () => [...(w.__RENDIV_AUDIO_SOURCES__ as Map<string, object> | undefined ?? new Map()).values()];

describe('transitions', () => {
  const two = (enter: EditClip['enter'], more: Partial<EditClip> = {}) => edit({ V1: [
    { id: 'b', shot: 'Count', at: 50, len: 40, props: { label: 'new' }, enter },
    { id: 'a', shot: 'Count', at: 0, len: 50, props: { label: 'old' }, ...more },
  ] });
  const layer = (container: HTMLElement, label: string) =>
    [...container.querySelectorAll<HTMLElement>('[data-rendiv-namepath]')].find((el) => el.textContent?.startsWith(label))!;

  it('keeps the clip before it on its last frame underneath, for 12 frames', () => {
    expect(texts(render(ui(two(undefined), 50)).container)).toEqual(['new 0']);
    expect(texts(render(ui(two('fade'), 49, 'studio', true)).container)).toEqual(['old 49 playing']);
    expect(texts(render(ui(two('fade'), 53, 'studio', true)).container)).toEqual(['old 49', 'new 3 playing']);
    expect(texts(render(ui(two('fade'), 62)).container)).toEqual(['new 12']);
    expect(texts(render(ui(two('fade', { len: 25, speed: 2, at: 25 }), 53)).container)).toEqual(['old 48', 'new 3']);
    expect(texts(render(ui(two('fade', { len: 49 }), 53)).container)).toEqual(['new 3']);
  });

  it('starts from nothing and ends as a plain clip', () => {
    const style = (enter: EditClip['enter'], frame: number) => layer(render(ui(two(enter), frame)).container, 'new').style;
    expect(style('fade', 50).opacity).toBe('0');
    expect(Number(style('fade', 56).opacity)).toBeCloseTo(0.875);
    expect(style('fade', 62).opacity).toBe('');
    expect(style('slide', 50).transform).toBe('translateX(100%)');
    expect(style('slide', 62).transform).toBe('');
  });

  it('goes over from one section to the next', () => {
    const next = edit({ V1: [{ id: 'c', shot: 'Count', at: 0, len: 40, enter: 'fade' }] }, 'Setup');
    expect(texts(render(ui([two(undefined), next], 92)).container)).toEqual(['new 39', 'shot 2']);
  });

  it('fades a picture out at the end of its clip', () => {
    const opacity = (frame: number) => layer(render(ui(one({ shot: 'Count', fadeOut: 10 }), frame)).container, 'shot').style.opacity;
    expect([opacity(20), opacity(45)]).toEqual(['1', '0.5']);
  });
});

describe('sound of an edit', () => {
  it('fades in the player and tells the renderer about it', () => {
    const data = edit({ MU: [{ id: 'm', file: 'music.mp3', at: 10, len: 100, volume: 50, fadeIn: 20, fadeOut: 40 }] });
    const loud = (frame: number) => render(ui(data, frame)).container.querySelector('audio')!.volume;
    expect([loud(10), loud(20), loud(50), loud(100)]).toEqual([0, 0.25, 0.5, 0.125]);
    delete w.__RENDIV_AUDIO_SOURCES__;
    render(ui(data, 15, 'rendering'));
    expect(sounds()).toEqual([{
      type: 'audio', src: '/music.mp3', startAtFrame: 10, durationInFrames: 100, startFrom: 0, volume: 0.5, playbackRate: 1,
      fadeIn: { from: 10, frames: 20 }, fadeOut: { from: 70, frames: 40 },
    }]);
  });

  it('places the sound inside a shot, cut at both ends of the clip', () => {
    const heard = (clip: Partial<EditClip>) => {
      delete w.__RENDIV_AUDIO_SOURCES__;
      render(ui(one({ shot: 'Loud', at: 100, ...clip }), 100 + (clip.in ? 0 : 12), 'rendering'));
      return sounds().map((s) => { const { startAtFrame, durationInFrames, startFrom } = s as Record<string, number>; return [startAtFrame, durationInFrames, startFrom]; });
    };
    expect(heard({ len: 25 })).toEqual([[110, 15, 0]]);
    // The shot ends after 40 frames, and its last frame is silent.
    expect(heard({ len: 60 })).toEqual([[110, 30, 0]]);
    expect(heard({ len: 20, in: 14 })).toEqual([[100, 20, 4]]);
    expect(heard({ len: 15, speed: 2 })).toEqual([[105, 10, 0]]);
    expect(heard({ len: 8, in: 14, speed: 2 })).toEqual([[100, 8, 4]]);
  });
});

describe('captions', () => {
  const said = 'The moon goes round, once in a month or so'.split(' ').map((word, i) => ({ word: ` ${word}`, start: i / 3, end: i / 3 + 0.3 }));
  const data: EditData = { ...edit({ VO: [{ id: 'v', file: 'v.mp3', words: 'v.json', at: 100, len: 90, in: 10 }] }), captions: true };
  const lines = (container: HTMLElement) => container.textContent;
  // jsdom has no fonts.
  const fonts = new Set<{ family: string }>();
  beforeEach(() => {
    vi.stubGlobal('FontFace', class { constructor(readonly family: string) {} async load() { return this; } });
    Object.defineProperty(document, 'fonts', { value: fonts, configurable: true });
  });

  it('shows the words of the voice in short lines, where they are heard', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ segments: [{ words: said }] }) })));
    const at = async (frame: number, edited = data) => {
      const { container } = render(ui(edited, frame, 'rendering'));
      expect(getPendingHoldCount()).toBe(edited.captions ? 1 : 0);
      await vi.waitFor(async () => { await act(async () => {}); expect(getPendingHoldCount()).toBe(0); });
      return lines(container);
    };
    // "The" is cut away with the first 10 frames of the voice.
    expect(await at(100)).toBe('moon goes round,');
    expect(await at(130)).toBe('once in a month or');
    expect(await at(180)).toBe('so');
    expect(await at(189)).toBe('');
    expect(await at(130, { ...data, captions: undefined })).toBe('');
  });

  it('bring their font, so that they look the same everywhere', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ words: said }) })));
    const { container } = render(ui(data, 100, 'rendering'));
    await vi.waitFor(async () => { await act(async () => {}); expect(getPendingHoldCount()).toBe(0); });
    const [{ family }] = fonts;
    expect(container.querySelector<HTMLElement>('[style*=font-family]')!.style.fontFamily).toMatch(new RegExp(`^["']${family}["']`));
  });

  it('does not render without words that are missing', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false })));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect((await act(async () => render(ui(data, 100)))).container.textContent).toBe('');
    class Catch extends React.Component<{ children: React.ReactNode }> {
      state = { message: '' };
      static getDerivedStateFromError = (error: Error) => ({ message: error.message });
      render() { return this.state.message || this.props.children; }
    }
    expect((await act(async () => render(<Catch>{ui(data, 100, 'rendering')}</Catch>))).container.textContent).toBe('Captions: v.json was not found');
    expect(getPendingHoldCount()).toBe(0);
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
