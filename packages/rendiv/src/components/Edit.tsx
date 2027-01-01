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
import { ClipSoundContext, type ClipSound } from '../clip-sound';
import { getLiveEdits, resolveSections, sectionDuration, subscribeToLiveEdits } from '../edit-store';
import { useFrame } from '../hooks/use-frame';
import { staticFile } from '../static-file';
import type { EditClip, EditData, EditInfo, EditShot, EditShots, EditTrackName } from '../types/edit';
import { Audio } from './Audio';
import { CanvasElement } from './canvas-element';
import { EditCaptions } from './edit-captions';
import { Fill } from './Fill';
import { Img } from './Img';
import { OffthreadVideo } from './offthread-video';
import { Sequence } from './Sequence';

export interface EditProps {
  /** The content of a `.edit.json` file. Several sections play one after the other. */
  data: EditData | EditData[];
  /** The shots that clips refer to by name. */
  shots?: EditShots;
  /** Changes how captions look: font, size, colour, … */
  captionStyle?: CSSProperties;
}

const TRACKS: EditTrackName[] = ['V2', 'V1', 'VO', 'FX', 'MU'];
/** Every transition takes this long. */
export const TRANSITION_FRAMES = 12;
const IMAGE = /\.(png|jpe?g|gif|webp|avif|svg|bmp)$/i;
const NO_SHOTS: EditShots = {};
const mediaStyle: CSSProperties = { width: '100%', height: '100%', objectFit: 'contain' };

/** Plays an edit: every clip becomes an ordinary `<Sequence>`. */
export function Edit({ data, shots: givenShots = NO_SHOTS, captionStyle }: EditProps): React.ReactElement {
  const live = useSyncExternalStore(subscribeToLiveEdits, getLiveEdits, () => undefined);
  // Written inline, lists and objects are new on every render. The Studio is only told about real changes.
  const sections = useKept(resolveSections(data, live), sameSections);
  const shots = useKept(givenShots, sameShots);
  const frame = useFrame();
  const composition = useContext(CompositionContext);
  const isRendering = useContext(RendivEnvironmentContext).environment === 'rendering';
  const parent = useContext(SequenceContext);
  const isNested = parent.id !== null;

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

  const placed = useMemo(() => placeClips(sections), [sections]);
  const clips = placed.flatMap(({ key, clip, track, from, stays }) => {
    const premountFor = clip.file ? premountFile : 0;
    if (frame < from - premountFor || frame >= from + clip.len + stays) return [];
    const content = (
      <Clip
        clip={clip}
        track={track}
        shots={shots}
        from={parent.accumulatedOffset + from}
        gain={isRendering ? 1 : fadeAt(clip, frame - from)}
      />
    );
    const held = stays > 0
      ? <HoldLastFrame length={Math.floor((clip.len - 1) * (clip.speed ?? 1)) + 1}>{content}</HoldLastFrame>
      : content;
    return [
      <Sequence
        key={key}
        name={clip.shot ?? clip.file}
        from={from}
        durationInFrames={clip.len + stays}
        playbackRate={clip.speed}
        trackIndex={TRACKS.indexOf(track)}
        premountFor={premountFor}
        style={pictureStyle(clip, frame - from)}
      >
        {isRendering ? held : <ClipErrorBoundary clip={clip} shots={shots}>{held}</ClipErrorBoundary>}
      </Sequence>,
    ];
  });
  return (
    <>
      {clips}
      {sections.some((section) => section.captions) && <EditCaptions sections={sections} style={captionStyle} />}
    </>
  );
}

Edit.displayName = 'Edit';

interface PlacedClip {
  key: string;
  clip: EditClip;
  track: EditTrackName;
  from: number;
  /** Frames it stays on screen after its end, under the clip that comes in over it. */
  stays: number;
}

/** All clips at their place in the composition, in the order they are drawn. */
function placeClips(sections: EditData[]): PlacedClip[] {
  const placed: PlacedClip[] = [];
  let start = 0;
  for (const edit of sections) {
    for (const track of TRACKS) {
      for (const clip of [...edit.tracks[track]].sort((a, b) => a.at - b.at)) {
        placed.push({ key: `${edit.section}/${clip.id}`, clip, track, from: start + clip.at, stays: 0 });
      }
    }
    start += sectionDuration(edit);
  }
  for (const { clip, track, from } of placed) {
    if (track !== 'V1' || !clip.enter) continue;
    const before = placed.find((other) => other.track === 'V1' && other.from + other.clip.len === from);
    if (before) before.stays = Math.min(TRANSITION_FRAMES, clip.len);
  }
  return placed;
}

/** How far the fades of a clip have come at a frame of it: 0 is silent or invisible, 1 is all there. */
function fadeAt({ len, fadeIn = 0, fadeOut = 0 }: EditClip, frame: number): number {
  const comes = fadeIn ? frame / fadeIn : 1;
  const goes = fadeOut ? (len - frame) / fadeOut : 1;
  return Math.min(1, Math.max(0, comes)) * Math.min(1, Math.max(0, goes));
}

/** The transition a clip comes in with, and its fade at the end. */
function pictureStyle(clip: EditClip, frame: number): CSSProperties | undefined {
  const opacity = clip.fadeOut ? fadeAt({ ...clip, fadeIn: 0 }, frame) : undefined;
  if (!clip.enter || frame >= TRANSITION_FRAMES) return opacity === undefined ? undefined : { opacity };
  const done = 1 - (1 - Math.max(0, frame) / TRANSITION_FRAMES) ** 3;
  switch (clip.enter) {
    case 'fade': return { opacity: done * (opacity ?? 1) };
    case 'slide': return { opacity, transform: `translateX(${(1 - done) * 100}%)` };
    case 'wipe': return { opacity, clipPath: `inset(0 ${(1 - done) * 100}% 0 0)` };
    case 'clock-wipe': return { opacity, clipPath: clockHand(done) };
    default: return { opacity };
  }
}

/** The part of the picture a clock hand has passed. 71 % reaches just over the corners. */
function clockHand(done: number): string {
  const points = Array.from({ length: 65 }, (_, i) => {
    const angle = (i / 64) * done * 2 * Math.PI;
    return `${50 + Math.sin(angle) * 71}% ${50 - Math.cos(angle) * 71}%`;
  });
  return `polygon(50% 50%, ${points.join(', ')})`;
}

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
  /** First frame of the clip in the composition. */
  from: number;
  /** Loudness of the clip at this frame, when it is not a render. */
  gain: number;
}

function Clip({ clip, track, shots, from, gain }: ClipProps): React.ReactElement {
  const shot = clip.shot !== undefined && Object.hasOwn(shots, clip.shot) ? shots[clip.shot] : undefined;
  if (clip.shot !== undefined && !shot) throw new Error(`There is no shot named "${clip.shot}" in the shots given to <Edit>.`);
  const length = shot && shotLength(clip, shot);

  const sound = useMemo<ClipSound>(() => {
    const { len, in: skip = 0, speed = 1, fadeIn, fadeOut } = clip;
    return {
      from,
      // A shot is silent once it has ended.
      to: from + (length === undefined ? len : Math.min(len, (length - skip) / speed)),
      // The frames of a shot are its own, those of a file are already the composition's.
      speed: length === undefined ? 1 : speed,
      fadeIn: fadeIn ? { from, frames: fadeIn } : undefined,
      fadeOut: fadeOut ? { from: from + len - fadeOut, frames: fadeOut } : undefined,
      gain,
    };
  }, [clip, from, length, gain]);

  return (
    <ClipSoundContext.Provider value={sound}>
      {shot ? <Picture clip={clip}><ShotClip clip={clip} shot={shot} length={length!} /></Picture> : <FileClip clip={clip} track={track} />}
    </ClipSoundContext.Provider>
  );
}

const Picture = ({ clip: { x = 0, y = 0, scale = 100, opacity = 100 }, children }: { clip: EditClip; children: ReactNode }): React.ReactElement => (
  <Fill style={{ transform: `translate(${x}px, ${y}px) scale(${scale / 100})`, opacity: opacity / 100 }}>{children}</Fill>
);

function FileClip({ clip, track }: { clip: EditClip; track: EditTrackName }): React.ReactElement {
  const isRendering = useContext(RendivEnvironmentContext).environment === 'rendering';
  const { volume = 100 } = clip;
  // A media element in the browser cannot play louder than 1.
  const loudness = isRendering ? volume / 100 : Math.min(1, volume / 100);

  if (track !== 'V1' && track !== 'V2') {
    return <Audio src={staticFile(clip.file!)} startFrom={clip.in} volume={loudness} />;
  }
  return (
    <Picture clip={clip}>
      {IMAGE.test(clip.file!)
        ? <Img src={staticFile(clip.file!)} style={mediaStyle} />
        : <OffthreadVideo src={staticFile(clip.file!)} startFrom={clip.in} volume={loudness} style={mediaStyle} />}
    </Picture>
  );
}

const shotLength = (clip: EditClip, { durationInFrames, defaultProps }: EditShot): number =>
  typeof durationInFrames === 'function' ? durationInFrames({ ...defaultProps, ...clip.props }) : durationInFrames;

function ShotClip({ clip, shot, length }: { clip: EditClip; shot: EditShot; length: number }): React.ReactElement {
  const { in: skip = 0, speed = 1 } = clip;
  const { component: Shot, defaultProps } = shot;
  const props = { ...defaultProps, ...clip.props };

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
