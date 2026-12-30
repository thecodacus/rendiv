import React, {
  Component,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
  type CSSProperties,
  type ReactNode,
} from 'react';
import { TimelineContext, type TimelineContextValue } from '../context/TimelineContext';
import { SequenceContext } from '../context/SequenceContext';
import { CompositionContext } from '../context/CompositionContext';
import { RendivEnvironmentContext } from '../context/RendivEnvironmentContext';
import { getLiveEdits, resolveSections, sectionDuration, subscribeToLiveEdits } from '../edit-store';
import { useFrame } from '../hooks/use-frame';
import { staticFile } from '../static-file';
import type { EditClip, EditData, EditInfo, EditShot, EditShots, EditTrackName } from '../types/edit';
import { Audio } from './Audio';
import { CanvasElement } from './canvas-element';
import { Fill } from './Fill';
import { Img } from './Img';
import { OffthreadVideo } from './offthread-video';
import { Sequence } from './Sequence';

export interface EditProps {
  /** The content of a `.edit.json` file. Several sections play one after the other. */
  data: EditData | EditData[];
  /** The shots that clips refer to by name. */
  shots?: EditShots;
}

const TRACKS: EditTrackName[] = ['V2', 'V1', 'VO', 'FX', 'MU'];
const IMAGE = /\.(png|jpe?g|gif|webp|avif|svg|bmp)$/i;
const NO_SHOTS: EditShots = {};
const mediaStyle: CSSProperties = { width: '100%', height: '100%', objectFit: 'contain' };

/** Plays an edit: every clip becomes an ordinary `<Sequence>`. */
export function Edit({ data, shots: givenShots = NO_SHOTS }: EditProps): React.ReactElement {
  const live = useSyncExternalStore(subscribeToLiveEdits, getLiveEdits, () => undefined);
  // Written inline, lists and objects are new on every render. The Studio is only told about real changes.
  const sections = useKept(resolveSections(data, live), sameSections);
  const shots = useKept(givenShots, sameShots);
  const frame = useFrame();
  const composition = useContext(CompositionContext);
  const isRendering = useContext(RendivEnvironmentContext).environment === 'rendering';
  const isNested = useContext(SequenceContext).id !== null;

  const infoRef = useRef<EditInfo | null>(null);

  // Tell the Studio which edit is on screen, unless it is only a part of the composition.
  // A layout effect, so the right room shows before the first paint.
  useLayoutEffect(() => {
    if (isRendering || isNested) return;
    const w = window as unknown as Record<string, unknown>;
    const info: EditInfo = { sections, shots };
    w.__RENDIV_EDIT_INFO__ = info;
    infoRef.current = info;
    document.dispatchEvent(new CustomEvent('rendiv:edit-info'));
  }, [sections, shots, isRendering, isNested]);
  useLayoutEffect(() => () => {
    const w = window as unknown as Record<string, unknown>;
    if (!infoRef.current || w.__RENDIV_EDIT_INFO__ !== infoRef.current) return;
    delete w.__RENDIV_EDIT_INFO__;
    document.dispatchEvent(new CustomEvent('rendiv:edit-info'));
  }, []);

  // Files are mounted a second early in the player, so a cut does not wait for them to load.
  const premountFile = isRendering ? 0 : composition?.fps ?? 30;

  let start = 0;
  const clips: ReactNode[] = [];
  for (const edit of sections) {
    TRACKS.forEach((track, trackIndex) => {
      for (const clip of edit.tracks[track]) {
        const from = start + clip.at;
        const premountFor = clip.file ? premountFile : 0;
        if (frame < from - premountFor || frame >= from + clip.len) continue;
        clips.push(
          <Sequence
            key={`${edit.section}/${clip.id}`}
            name={clip.shot ?? clip.file}
            from={from}
            durationInFrames={clip.len}
            playbackRate={clip.speed}
            trackIndex={trackIndex}
            premountFor={premountFor}
          >
            {isRendering
              ? <Clip clip={clip} track={track} shots={shots} />
              : (
                <ClipErrorBoundary clip={clip} shots={shots}>
                  <Clip clip={clip} track={track} shots={shots} />
                </ClipErrorBoundary>
              )}
          </Sequence>,
        );
      }
    });
    start += sectionDuration(edit);
  }
  return <>{clips}</>;
}

Edit.displayName = 'Edit';

/** The previous value as long as the new one is the same. */
function useKept<T>(value: T, same: (a: T, b: T) => boolean): T {
  const kept = useRef(value);
  if (!same(kept.current, value)) kept.current = value;
  return kept.current;
}

const sameSections = (a: EditData[], b: EditData[]): boolean =>
  a.length === b.length && a.every((section, i) => section === b[i]);

const sameShots = (a: EditShots, b: EditShots): boolean => {
  if (a === b) return true;
  const names = Object.keys(a);
  return names.length === Object.keys(b).length && names.every((name) =>
    a[name].component === b[name]?.component && a[name].durationInFrames === b[name].durationInFrames &&
    JSON.stringify(a[name].defaultProps) === JSON.stringify(b[name].defaultProps));
};

interface ClipProps {
  clip: EditClip;
  track: EditTrackName;
  shots: EditShots;
}

function Clip({ clip, track, shots }: ClipProps): React.ReactElement {
  const isRendering = useContext(RendivEnvironmentContext).environment === 'rendering';
  const { x = 0, y = 0, scale = 100, opacity = 100, volume = 100 } = clip;
  // A media element in the browser cannot play louder than 1.
  const gain = isRendering ? volume / 100 : Math.min(1, volume / 100);

  if (track !== 'V1' && track !== 'V2') {
    return <Audio src={staticFile(clip.file!)} startFrom={clip.in} volume={gain} />;
  }

  let picture: ReactNode;
  if (clip.shot !== undefined) {
    const shot = Object.hasOwn(shots, clip.shot) ? shots[clip.shot] : undefined;
    if (!shot) throw new Error(`There is no shot named "${clip.shot}" in the shots given to <Edit>.`);
    picture = <ShotClip clip={clip} shot={shot} />;
  } else if (IMAGE.test(clip.file!)) {
    picture = <Img src={staticFile(clip.file!)} style={mediaStyle} />;
  } else {
    picture = <OffthreadVideo src={staticFile(clip.file!)} startFrom={clip.in} volume={gain} style={mediaStyle} />;
  }

  return (
    <Fill style={{ transform: `translate(${x}px, ${y}px) scale(${scale / 100})`, opacity: opacity / 100 }}>
      {picture}
    </Fill>
  );
}

function ShotClip({ clip, shot }: { clip: EditClip; shot: EditShot }): React.ReactElement {
  const { in: skip = 0, speed = 1 } = clip;
  const { component: Shot, durationInFrames, defaultProps } = shot;
  const props = { ...defaultProps, ...clip.props };
  const length = typeof durationInFrames === 'function' ? durationInFrames(props) : durationInFrames;

  return (
    <Sequence name={clip.shot} from={-skip} durationInFrames={skip + Math.ceil(clip.len * speed)} layout="none">
      <HoldLastFrame length={length}>
        {/* What was adjusted in the shot's own composition applies here too. */}
        <CanvasElement id={clip.shot!}>
          <Shot {...props} />
        </CanvasElement>
      </HoldLastFrame>
    </Sequence>
  );
}

/** When the clip is longer than its shot, the shot's last frame stays on screen. */
function HoldLastFrame({ length, children }: { length: number; children: ReactNode }): React.ReactElement {
  const timeline = useContext(TimelineContext);
  const lastFrame = useContext(SequenceContext).accumulatedOffset + length - 1;
  const held = timeline.frame > lastFrame;
  const value = useMemo<TimelineContextValue>(() => {
    const playing = timeline.playing && !held;
    return { frame: Math.min(timeline.frame, lastFrame), playing, playingRef: { current: playing } };
  }, [timeline.frame, timeline.playing, lastFrame, held]);

  return <TimelineContext.Provider value={value}>{children}</TimelineContext.Provider>;
}

interface ClipErrorBoundaryProps {
  clip: EditClip;
  shots: EditShots;
  children: ReactNode;
}

/** Outside a render, a broken shot shows its error in its own place instead of taking the whole edit down. */
class ClipErrorBoundary extends Component<ClipErrorBoundaryProps, { error: Error | null }> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error): { error: Error } {
    return { error };
  }

  componentDidMount(): void {
    document.addEventListener('rendiv:edit-retry', this.retry);
  }

  componentDidUpdate(prev: ClipErrorBoundaryProps): void {
    if (this.state.error && (prev.clip !== this.props.clip || prev.shots !== this.props.shots)) this.retry();
  }

  componentWillUnmount(): void {
    document.removeEventListener('rendiv:edit-retry', this.retry);
  }

  /** The Studio asks for this after a hot update. */
  private retry = (): void => {
    if (this.state.error) this.setState({ error: null });
  };

  render(): ReactNode {
    const { error } = this.state;
    if (!error) return this.props.children;
    return (
      <Fill style={{ background: '#2a2f36', color: '#fff', alignItems: 'center', justifyContent: 'center', textAlign: 'center', padding: '8%', fontFamily: 'system-ui, sans-serif', fontSize: 36, lineHeight: 1.4 }}>
        <div>{this.props.clip.shot ?? this.props.clip.file}</div>
        <div style={{ opacity: 0.7 }}>{error.message}</div>
      </Fill>
    );
  }
}
