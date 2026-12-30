import React from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import {
  CanvasElement,
  CompositionContext,
  getPendingHoldCount,
  RendivEnvironmentContext,
  SequenceContext,
  TimelineContext,
  type CompositionConfig,
  type EditShot,
} from '@rendiv/core';

// A still picture of a shot: the shot is drawn once at one frame, out of sight, and its result is copied as plain
// elements. The copy costs nothing to keep, and the shot itself is taken down again (browsers allow only a few 3D canvases).
// Everything happens in shadow roots, because shots reuse ids inside their SVGs.

export interface ShotPictureRequest {
  name: string;
  shot: EditShot;
  props?: Record<string, unknown>;
  frame: number;
  config: CompositionConfig;
}

const pictures = new Map<string, Promise<Node>>();
let queue: Promise<unknown> = Promise.resolve();
let paused = false;
let resume: (() => void) | null = null;
let styles: { count: number; sheet: CSSStyleSheet } | null = null;

/** Playing comes first: no pictures are taken meanwhile. */
export function pausePictures(on: boolean): void {
  paused = on;
  if (!on) {
    resume?.();
    resume = null;
  }
}

// After a hot update the shots may look different. `Picture` listens to the same event and asks again.
document.addEventListener('rendiv:edit-retry', () => {
  pictures.clear();
  styles = null;
});

export function shotPicture(request: ShotPictureRequest): Promise<Node> {
  const key = JSON.stringify([request.name, request.shot.defaultProps, request.props, request.frame]);
  let picture = pictures.get(key);
  if (!picture) {
    picture = queue.then(async () => {
      if (paused) await new Promise<void>((resolve) => { resume = resolve; });
      return draw(request);
    });
    queue = picture.catch(() => {});
    pictures.set(key, picture);
  }
  return picture;
}

/** Puts a copy of the picture into an element, scaled to its width. */
export function showPicture(host: HTMLElement, picture: Node, scale: number): void {
  const root = host.shadowRoot ?? host.attachShadow({ mode: 'open' });
  root.adoptedStyleSheets = [pageStyles()];
  const frame = document.createElement('div');
  // Shots expect the page's defaults, not the font and colour of the Studio around them.
  frame.style.cssText = `all:initial;position:absolute;left:0;top:0;transform-origin:0 0;transform:scale(${scale});pointer-events:none`;
  frame.append(picture.cloneNode(true));
  root.replaceChildren(frame);
}

/** The styles of the page, which do not reach into a shadow root by themselves. */
function pageStyles(): CSSStyleSheet {
  if (styles?.count === document.styleSheets.length) return styles.sheet;
  const sheet = new CSSStyleSheet();
  const rules: string[] = [];
  for (const source of document.styleSheets) {
    try {
      for (const rule of source.cssRules) if (!(rule instanceof CSSImportRule)) rules.push(rule.cssText);
    } catch {
      // A sheet from another site cannot be read.
    }
  }
  sheet.replaceSync(rules.join('\n'));
  styles = { count: document.styleSheets.length, sheet };
  return sheet;
}

/** Sequences inside a picture have this one as their outermost parent, which keeps them out of the list of layers. */
export const PICTURE_SEQUENCE = 'picture';

class Quiet extends React.Component<{ children: React.ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() { return this.state.failed ? null : this.props.children; }
}

const InPicture: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <SequenceContext.Provider value={{ ...React.useContext(SequenceContext), id: PICTURE_SEQUENCE }}>{children}</SequenceContext.Provider>
);

async function draw({ name, shot, props, frame, config }: ShotPictureRequest): Promise<Node> {
  const host = document.createElement('div');
  host.style.cssText = `position:fixed;left:-20000px;top:0;width:${config.width}px;height:${config.height}px;overflow:hidden`;
  const shadow = host.attachShadow({ mode: 'open' });
  shadow.adoptedStyleSheets = [pageStyles()];
  const stage = document.createElement('div');
  stage.style.cssText = `position:relative;width:${config.width}px;height:${config.height}px;overflow:hidden;background:#000`;
  shadow.append(stage);
  document.body.append(host);
  const root = createRoot(stage);
  const Shot = shot.component;
  try {
    flushSync(() => root.render(
      <RendivEnvironmentContext.Provider value={{ environment: 'player' }}>
        <CompositionContext.Provider value={config}>
          <TimelineContext.Provider value={{ frame, playing: false, playingRef: { current: false } }}>
            <InPicture><Quiet><CanvasElement id={name}><Shot {...shot.defaultProps} {...props} /></CanvasElement></Quiet></InPicture>
          </TimelineContext.Provider>
        </CompositionContext.Provider>
      </RendivEnvironmentContext.Provider>,
    ));
    await settled(stage);
    return copy(stage);
  } finally {
    root.unmount();
    host.remove();
  }
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Images loaded, videos at their frame, nothing held back. Gives up after three seconds and takes what is there. */
async function settled(stage: HTMLElement): Promise<void> {
  for (let i = 0; i < 60; i++) {
    await pause(50);
    const images = [...stage.querySelectorAll('img')].every((img) => img.complete);
    const videos = [...stage.querySelectorAll('video')].every((video) => video.readyState >= 2 && !video.seeking);
    if (images && videos && getPendingHoldCount() === 0) return;
  }
}

function copy(stage: HTMLElement): Node {
  const result = stage.cloneNode(true) as HTMLElement;
  const drawn = stage.querySelectorAll<HTMLCanvasElement | HTMLVideoElement>('canvas, video');
  result.querySelectorAll<HTMLElement>('canvas, video').forEach((element, i) => {
    const source = drawn[i];
    const image = document.createElement('img');
    image.style.cssText = element.style.cssText;
    image.className = element.className;
    try {
      const box = source.getBoundingClientRect();
      const small = document.createElement('canvas');
      const width = source instanceof HTMLVideoElement ? source.videoWidth : source.width;
      const height = source instanceof HTMLVideoElement ? source.videoHeight : source.height;
      const scale = Math.min(1, 480 / width);
      small.width = width * scale;
      small.height = height * scale;
      small.getContext('2d')!.drawImage(source, 0, 0, small.width, small.height);
      image.src = small.toDataURL('image/webp', 0.8);
      image.style.width ||= `${box.width}px`;
      image.style.height ||= `${box.height}px`;
    } catch {
      // Nothing to show for this one.
    }
    element.replaceWith(image);
  });
  result.querySelectorAll('audio, script, iframe').forEach((element) => element.remove());
  return result;
}
