import type { ComponentType } from 'react';

/** V2 lies over V1. VO, FX and MU hold voice, sound effects and music. */
export type EditTrackName = 'V2' | 'V1' | 'VO' | 'FX' | 'MU';

/** One clip on a track: a shot (React component) or a file from the public folder. */
export interface EditClip {
  /** Stable id, unique in the section. */
  id: string;
  /** Name of a shot in the `shots` given to `<Edit>`. */
  shot?: string;
  /** Path of a video, image or sound in the public folder. */
  file?: string;
  /** First frame on the timeline, counted from the start of the section. */
  at: number;
  /** Length on the timeline, in frames. */
  len: number;
  /** Frames skipped at the start of the source. Default: 0 */
  in?: number;
  /** The clip was cut by hand and no longer follows the length of its shot. */
  trimmed?: boolean;
  /** Id of the picture clip a sound moves with. */
  with?: string;
  /** Whisper transcript (JSON) of a voice file, in the public folder. */
  words?: string;
  /** Playback speed. Default: 1 */
  speed?: number;
  /** Size in percent. Default: 100 */
  scale?: number;
  /** Offset in composition pixels. */
  x?: number;
  y?: number;
  /** Opacity in percent. Default: 100 */
  opacity?: number;
  /** Volume in percent. Default: 100. Above 100 is only heard in a render. */
  volume?: number;
  /**
   * How a picture comes in over the one before it: "fade", "slide", "wipe" or "clock-wipe". Left out for a plain cut.
   * A string, because that is what TypeScript sees in an imported JSON file.
   */
  enter?: string;
  /** Frames a sound takes to become loud. */
  fadeIn?: number;
  /** Frames a picture takes to disappear, or a sound to become silent, at the end of the clip. */
  fadeOut?: number;
  /** Props for the shot. */
  props?: Record<string, unknown>;
}

/** One section of a video: the content of a `.edit.json` file. */
export interface EditData {
  section: string;
  /** Show the words of the voice on the picture. */
  captions?: boolean;
  tracks: Record<EditTrackName, EditClip[]>;
}

export interface EditShot {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  component: ComponentType<any>;
  /** The shot's own length, or a function that computes it from the clip's props. */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  durationInFrames: number | ((props: any) => number);
  /** What the shot gets when the clip says nothing else. The Studio makes a control for each. */
  defaultProps?: Record<string, unknown>;
}

export type EditShots = Record<string, EditShot>;

/** What a mounted `<Edit>` tells the Studio about itself. */
export interface EditInfo {
  sections: EditData[];
  shots: EditShots;
}
