import React, { useEffect, useRef, useState } from 'react';
import type { CompositionConfig, EditShot } from '@rendiv/core';
import { fileUrl, kindOf, videoPicture } from './media';
import { shotPicture, showPicture } from './shot-picture';

export interface PictureProps {
  shotName?: string;
  shot?: EditShot;
  props?: Record<string, unknown>;
  file?: string;
  /** Frame of the shot or the file. */
  frame: number;
  width: number;
  config: CompositionConfig;
}

/** While something is dragged, wait until it stands still before taking a new picture. */
const DELAY = 250;

/** A still picture of a shot, a video or an image. Plain grey until it is there. */
export const Picture: React.FC<PictureProps> = React.memo(({ shotName, shot, props, file, frame, width, config }) => {
  const host = useRef<HTMLDivElement>(null);
  const [image, setImage] = useState<string | null>(null);
  const kind = file === undefined ? 'shot' : kindOf(file);
  const propsKey = JSON.stringify(props);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    const again = () => setVersion((v) => v + 1);
    document.addEventListener('rendiv:edit-retry', again);
    return () => document.removeEventListener('rendiv:edit-retry', again);
  }, []);

  useEffect(() => {
    let active = true;
    const timer = setTimeout(() => {
      if (kind === 'video') {
        videoPicture(file!, frame / config.fps).then((src) => { if (active) setImage(src); }, () => {});
      } else if (kind === 'shot' && shot) {
        shotPicture({ name: shotName!, shot, props, frame, config }).then((picture) => {
          if (active && host.current) showPicture(host.current, picture, width / config.width);
        }, () => {});
      }
    }, DELAY);
    return () => { active = false; clearTimeout(timer); };
  }, [kind, file, shotName, shot, propsKey, frame, width, config, version]);

  if (kind === 'shot') return <div ref={host} className="still" />;
  const src = kind === 'image' ? fileUrl(file!) : image;
  return <div className="still">{src && <img src={src} alt="" draggable={false} />}</div>;
});
