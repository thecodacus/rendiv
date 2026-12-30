// Hooks
export { useFrame } from './hooks/use-frame';
export { useCompositionConfig } from './hooks/use-composition-config';

// Components
export { Composition, type CompositionProps } from './components/Composition';
export { Sequence, type SequenceProps } from './components/Sequence';
export { Fill } from './components/Fill';
export { Still, type StillProps } from './components/Still';
export { Folder, type FolderProps } from './components/Folder';
export { Series, type SeriesProps, type SeriesSequenceProps } from './components/Series';
export { Loop, type LoopProps } from './components/Loop';
export { Freeze, type FreezeProps } from './components/Freeze';
export { CanvasElement, type CanvasElementProps } from './components/canvas-element';

// Edit
export { Edit, TRANSITION_FRAMES, type EditProps } from './components/Edit';
export { editDuration } from './edit-store';
export { loadWords, placeWords, type EditWord, type PlacedWord } from './edit-words';
export { shotsFrom } from './shots-from';
export type { EditClip, EditData, EditInfo, EditShot, EditShots, EditTrackName } from './types/edit';

// Media Components
export { Img, type ImgProps } from './components/Img';
export { Video, type VideoProps } from './components/Video';
export { Audio, type AudioProps } from './components/Audio';
export { AnimatedImage, type AnimatedImageProps } from './components/AnimatedImage';
export { IFrame, type IFrameProps } from './components/IFrame';
export { OffthreadVideo, type OffthreadVideoProps } from './components/offthread-video';
export { Prefetch, type PrefetchProps } from './components/Prefetch';

// Animation
export { interpolate, type InterpolateOptions, type ExtrapolationType } from './animation/interpolate';
export { spring, type SpringConfig, type SpringOptions } from './animation/spring';
export { getSpringDuration, type GetSpringDurationOptions } from './animation/measure-spring';
export { Easing, type EasingFunction } from './animation/easing';
export { blendColors } from './animation/interpolate-colors';

// Registration
export { setRootComponent, getRootComponent, getRootComponentVersion, onRootComponentChange } from './register-root';

// Utilities
export { staticFile } from './static-file';
export { prefetch } from './prefetch';
export { getInputProps } from './get-input-props';
export { getRendivEnvironment, useRendivEnvironment } from './get-rendiv-environment';
export {
  holdRender,
  releaseRender,
  abortRender,
  getPendingHoldCount,
  getPendingHoldLabels,
  type HoldRenderOptions,
} from './delay-render';

// Contexts (for Player, Renderer, Studio packages)
export { TimelineContext, type TimelineContextValue } from './context/TimelineContext';
export { CompositionContext, type CompositionConfig } from './context/CompositionContext';
export { SequenceContext, type SequenceContextValue } from './context/SequenceContext';
export {
  RendivEnvironmentContext,
  type RendivEnvironment,
  type RendivEnvironmentContextValue,
} from './context/RendivEnvironmentContext';
export {
  CompositionManagerContext,
  type CompositionManagerContextValue,
  type CompositionEntry,
  type ResolveConfigFunction,
} from './context/CompositionManagerContext';
export { FolderContext } from './context/FolderContext';
export { CanvasElementContext } from './context/canvas-element-context';
export {
  TimelineRegistryContext,
  type TimelineRegistryContextValue,
  type TimelineEntry,
} from './context/TimelineRegistryContext';
export { type TimelineOverride } from './types/timeline-override';
