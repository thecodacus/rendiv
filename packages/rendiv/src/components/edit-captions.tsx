import React, { useContext, useEffect, useLayoutEffect, useMemo, useState, type CSSProperties } from 'react';
import { CompositionContext } from '../context/CompositionContext';
import { RendivEnvironmentContext } from '../context/RendivEnvironmentContext';
import { holdRender, releaseRender } from '../delay-render';
import { sectionDuration } from '../edit-store';
import { loadWords, makeCaptions, placeWords, type EditWord } from '../edit-words';
import { useFrame } from '../hooks/use-frame';
import type { EditData } from '../types/edit';
import { Fill } from './Fill';

interface Loaded {
  words: ReadonlyMap<string, EditWord[]>;
  /** The files these words are from. */
  of: string;
  error?: Error;
}

const FONT = 'Rendiv Captions';
let font: Promise<void> | undefined;
/** Loaded with the first captions. A video without them does not carry it along. */
const loadFont = (): Promise<void> => (font ??= import('../caption-font').then(({ loadCaptionFont }) => loadCaptionFont(FONT)));

/** The words of the voice, at the bottom of the picture. */
export function EditCaptions({ sections, style }: { sections: EditData[]; style?: CSSProperties }): React.ReactElement | null {
  const frame = useFrame();
  const { fps, width } = useContext(CompositionContext)!;
  const files = [...new Set(sections.flatMap((s) => (s.captions ? s.tracks.VO.flatMap((clip) => clip.words ?? []) : [])))].join('\n');
  const isRendering = useContext(RendivEnvironmentContext).environment === 'rendering';
  const [{ words, of, error }, setLoaded] = useState<Loaded>({ words: new Map(), of: '' });

  useEffect(() => {
    let active = true;
    const names = files ? files.split('\n') : [];
    const words = names.map(async (file) => [file, await loadWords(file)] as const);
    Promise.all([Promise.all(words), names.length > 0 && loadFont()]).then(
      ([loaded]) => { if (active) setLoaded({ words: new Map(loaded), of: files }); },
      (reason) => { if (active) setLoaded({ words: new Map(), of: files, error: reason }); },
    );
    return () => { active = false; };
  }, [files]);

  // The frames of a render wait until the words are on screen.
  useLayoutEffect(() => {
    if (of === files) return;
    const hold = holdRender('Loading the words for the captions');
    return () => releaseRender(hold);
  }, [of, files]);

  const captions = useMemo(() => {
    let start = 0;
    return sections.flatMap((section) => {
      const from = start;
      start += sectionDuration(section);
      if (!section.captions) return [];
      return section.tracks.VO
        .flatMap((clip) => makeCaptions(placeWords(clip, clip.words === undefined ? [] : words.get(clip.words) ?? [], fps)))
        .map((caption) => ({ ...caption, at: from + caption.at, end: from + caption.end }));
    });
  }, [sections, words, fps]);

  // Better no export than one that silently lacks its captions.
  if (error && isRendering) throw new Error(`Captions: ${error.message}`);
  const caption = captions.find((c) => frame >= c.at && frame < c.end);
  if (!caption) return null;
  const em = width * 0.033;
  return (
    <Fill style={{ zIndex: 10001, pointerEvents: 'none', justifyContent: 'flex-end', boxSizing: 'border-box', padding: `0 8% ${width * 0.034}px` }}>
      <div
        style={{
          textAlign: 'center',
          fontFamily: `'${FONT}', sans-serif`,
          textRendering: 'geometricPrecision',
          fontSize: em,
          fontWeight: 700,
          lineHeight: 1.2,
          color: '#fff',
          textShadow: `0 0 ${em * 0.12}px #000, 0 ${em * 0.05}px ${em * 0.15}px #000, 0 0 ${em * 0.42}px rgba(0, 0, 0, 0.7)`,
          ...style,
        }}
      >
        {caption.text}
      </div>
    </Fill>
  );
}
