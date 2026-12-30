import React, { useState, useCallback, useEffect } from 'react';
import type { CompositionEntry } from '@rendiv/core';
import './export-dialog.css';

export interface RenderSettings {
  renderType: 'video' | 'still';
  codec: 'mp4' | 'webm';
  outputPath: string;
  crf: number;
  concurrency: number;
  imageFormat: 'png' | 'jpeg';
  jpegQuality: number;
  encodingPreset?: string;
  videoEncoder?: string;
  gl: 'swiftshader' | 'egl' | 'angle';
  profiling: boolean;
  frame: number;
}

interface RenderSettingsModalProps {
  composition: CompositionEntry;
  inputProps: Record<string, unknown>;
  currentFrame?: number;
  onSubmit: (settings: RenderSettings) => void;
  onClose: () => void;
}

const codecOptions: Array<{ value: 'mp4' | 'webm'; label: string }> = [
  { value: 'mp4', label: 'MP4 (H.264)' },
  { value: 'webm', label: 'WebM (VP9)' },
];

const imageFormatOptions: Array<{ value: 'png' | 'jpeg'; label: string }> = [
  { value: 'png', label: 'PNG (lossless)' },
  { value: 'jpeg', label: 'JPEG (faster)' },
];

const presetOptions: Array<{ value: string; label: string }> = [
  { value: '', label: '(default)' },
  { value: 'ultrafast', label: 'ultrafast' },
  { value: 'fast', label: 'fast' },
  { value: 'medium', label: 'medium' },
  { value: 'slow', label: 'slow' },
  { value: 'veryslow', label: 'veryslow' },
];

const encoderOptions: Array<{ value: string; label: string }> = [
  { value: '', label: '(auto)' },
  { value: 'libx264', label: 'libx264 (CPU)' },
  { value: 'h264_videotoolbox', label: 'VideoToolbox (macOS GPU)' },
  { value: 'h264_nvenc', label: 'NVENC (NVIDIA GPU)' },
];

const glOptions: Array<{ value: 'swiftshader' | 'egl' | 'angle'; label: string }> = [
  { value: 'swiftshader', label: 'SwiftShader (CPU)' },
  { value: 'egl', label: 'EGL (GPU)' },
  { value: 'angle', label: 'ANGLE' },
];

export const RenderSettingsModal: React.FC<RenderSettingsModalProps> = React.memo(({
  composition,
  inputProps,
  currentFrame: currentPlayheadFrame = 0,
  onSubmit,
  onClose,
}) => {
  const isStillComposition = composition.type === 'still';
  const defaultRenderType = isStillComposition ? 'still' : 'video';
  const defaultExt = isStillComposition ? 'png' : 'mp4';

  const [renderType, setRenderType] = useState<'video' | 'still'>(defaultRenderType);
  const [codec, setCodec] = useState<'mp4' | 'webm'>('mp4');
  const [outputPath, setOutputPath] = useState(`out/${composition.id}.${defaultExt}`);
  const [crf, setCrf] = useState(18);
  const [concurrency, setConcurrency] = useState(4);
  const [imageFormat, setImageFormat] = useState<'png' | 'jpeg'>('jpeg');
  const [jpegQuality, setJpegQuality] = useState(80);
  const [encodingPreset, setEncodingPreset] = useState('');
  const [videoEncoder, setVideoEncoder] = useState('');
  const [gl, setGl] = useState<'swiftshader' | 'egl' | 'angle'>('angle');
  const [profiling, setProfiling] = useState(true);
  const [frame, setFrame] = useState(isStillComposition ? 0 : currentPlayheadFrame);
  const [more, setMore] = useState(false);

  const isStill = renderType === 'still';

  // Update output path extension when render type, codec, or image format changes
  const handleRenderTypeChange = useCallback((type: 'video' | 'still') => {
    setRenderType(type);
    setOutputPath(prev => {
      const base = prev.replace(/\.[^.]+$/, '');
      if (type === 'still') {
        return `${base}.${imageFormat === 'jpeg' ? 'jpeg' : 'png'}`;
      }
      return `${base}.${codec === 'webm' ? 'webm' : 'mp4'}`;
    });
  }, [imageFormat, codec]);

  const handleCodecChange = useCallback((newCodec: 'mp4' | 'webm') => {
    setCodec(newCodec);
    setOutputPath(prev => {
      const ext = newCodec === 'webm' ? '.webm' : '.mp4';
      return prev.replace(/\.(mp4|webm)$/, ext);
    });
  }, []);

  const handleImageFormatChange = useCallback((newFormat: 'png' | 'jpeg') => {
    setImageFormat(newFormat);
    if (renderType === 'still') {
      setOutputPath(prev => {
        const base = prev.replace(/\.[^.]+$/, '');
        return `${base}.${newFormat}`;
      });
    }
  }, [renderType]);

  // Close on Escape
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  // Close on backdrop click
  const handleBackdropClick = useCallback((e: React.MouseEvent) => {
    if (e.target === e.currentTarget) onClose();
  }, [onClose]);

  const handleSubmit = useCallback((e: React.FormEvent) => {
    e.preventDefault();
    onSubmit({
      renderType,
      codec,
      outputPath,
      crf,
      concurrency,
      imageFormat,
      jpegQuality,
      encodingPreset: encodingPreset || undefined,
      videoEncoder: videoEncoder || undefined,
      gl,
      profiling,
      frame,
    });
  }, [renderType, codec, outputPath, crf, concurrency, imageFormat, jpegQuality, encodingPreset, videoEncoder, gl, profiling, frame, onSubmit]);

  const number = (value: number, set: (n: number) => void, low: number, high: number, hint: string) => (
    <span>
      <small>{hint}</small>
      <input type="number" min={low} max={high} value={value} onChange={(e) => set(Math.min(high, Math.max(low, Number(e.target.value))))} />
    </span>
  );
  const select = <T extends string>(value: T, set: (value: T) => void, options: Array<{ value: T; label: string }>) => (
    <select value={value} onChange={(e) => set(e.target.value as T)}>
      {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  );

  return (
    <div className="export-backdrop" onClick={handleBackdropClick}>
      <form className="export-dialog" role="dialog" aria-label="Export" onSubmit={handleSubmit}>
        <div className="head">
          <b>Export</b>
          <span>{composition.id}</span>
        </div>
        <div className="rows">
          <label>What{select(renderType, handleRenderTypeChange, [{ value: 'video', label: 'Video' }, { value: 'still', label: 'One frame' }])}</label>
          {isStill
            ? <label>Frame{number(frame, setFrame, 0, composition.durationInFrames - 1, `0 to ${composition.durationInFrames - 1}`)}</label>
            : <label>Format{select(codec, handleCodecChange, codecOptions)}</label>}
          <label>File<input type="text" className="file" value={outputPath} onChange={(e) => setOutputPath(e.target.value)} /></label>

          <button type="button" className="more" aria-expanded={more} onClick={() => setMore(!more)}>More settings</button>
          {more && (
            <>
              {!isStill && <label>Quality{number(crf, setCrf, 0, 51, '0 is best, 51 worst')}</label>}
              <label>Frames as{select(imageFormat, handleImageFormatChange, imageFormatOptions)}</label>
              {imageFormat === 'jpeg' && <label>JPEG quality{number(jpegQuality, setJpegQuality, 1, 100, '100 is best')}</label>}
              {!isStill && <label>Encoder{select(videoEncoder, setVideoEncoder, encoderOptions)}</label>}
              {!isStill && <label>Encoder preset{select(encodingPreset, setEncodingPreset, presetOptions)}</label>}
              {!isStill && <label>Frames at once{number(concurrency, setConcurrency, 1, 16, 'browser tabs')}</label>}
              <label>Graphics{select(gl, setGl, glOptions)}</label>
              {!isStill && <label>Time each frame<input type="checkbox" checked={profiling} onChange={(e) => setProfiling(e.target.checked)} /></label>}
            </>
          )}
        </div>
        <div className="foot">
          <button type="button" onClick={onClose}>Cancel</button>
          <button type="submit" className="go">Export</button>
        </div>
      </form>
    </div>
  );
});

RenderSettingsModal.displayName = 'RenderSettingsModal';
