import React, { useState, useCallback, useMemo, useEffect, useLayoutEffect, useRef } from 'react';
import { createRoot } from 'react-dom/client';
import {
  getRootComponent,
  getRootComponentVersion,
  onRootComponentChange,
  CompositionManagerContext,
  type CompositionEntry,
  type TimelineEntry,
  type TimelineOverride,
} from '@rendiv/core';
import { Sidebar } from './Sidebar';
import { Preview } from './Preview';
import { AssetPreview } from './AssetPreview';
import type { AssetEntry } from './AssetBrowser';
import { TopBar } from './TopBar';
import { Timeline } from './Timeline';
import { TimelineEditor } from './TimelineEditor';
import { RenderQueue, type RenderJob } from './RenderQueue';
import { RenderSettingsModal, type RenderSettings } from './RenderSettingsModal';
import { Terminal } from './Terminal';
import { EditRoom, recallMemory } from './edit/EditRoom';
import { Rooms } from './edit/Rooms';
import { getEditInfo, useEditFiles, useEditInfo } from './edit/use-edits';
import { layoutStyles, scrollbarCSS, colors, fonts, tabToggleStyles } from './styles';

// --- Error Boundary ---
// Catches runtime errors in user composition code so Studio chrome stays alive.
// Resets automatically on Vite HMR updates.
class ErrorBoundary extends React.Component<
  { children: React.ReactNode; fallbackLabel?: string },
  { error: Error | null }
> {
  constructor(props: { children: React.ReactNode; fallbackLabel?: string }) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidMount() {
    // Reset error state when Vite pushes a hot update
    const hot = (import.meta as any).hot as
      | { on: (e: string, cb: () => void) => void; off?: (e: string, cb: () => void) => void }
      | undefined;
    if (hot) {
      this._hmrHandler = () => this.setState({ error: null });
      hot.on('vite:beforeUpdate', this._hmrHandler);
    }
  }

  componentWillUnmount() {
    const hot = (import.meta as any).hot as
      | { off?: (e: string, cb: () => void) => void }
      | undefined;
    if (hot?.off && this._hmrHandler) {
      hot.off('vite:beforeUpdate', this._hmrHandler);
    }
  }

  private _hmrHandler: (() => void) | null = null;

  render() {
    if (this.state.error) {
      const label = this.props.fallbackLabel ?? 'Component';
      return (
        <div style={{
          flex: 1,
          display: 'flex',
          flexDirection: 'column' as const,
          alignItems: 'center',
          justifyContent: 'center',
          padding: 32,
          color: colors.error,
          fontFamily: fonts.sans,
          gap: 12,
        }}>
          <div style={{ fontSize: 14, fontWeight: 600 }}>{label} Error</div>
          <pre style={{
            maxWidth: '90%',
            maxHeight: 200,
            overflow: 'auto',
            padding: 12,
            borderRadius: 6,
            backgroundColor: 'rgba(248,81,73,0.1)',
            border: '1px solid rgba(248,81,73,0.3)',
            fontSize: 12,
            whiteSpace: 'pre-wrap',
            wordBreak: 'break-word',
            color: '#e0a060',
          }}>
            {this.state.error.message}
          </pre>
          <div style={{ fontSize: 11, color: colors.textSecondary }}>Fix the error and save — Studio will recover automatically via HMR.</div>
        </div>
      );
    }
    return this.props.children;
  }
}

// Read the entry point from the generated code's data attribute (set by studio-entry-code)
const ENTRY_POINT = (window as unknown as Record<string, unknown>).__RENDIV_STUDIO_ENTRY__ as string ?? 'src/index.tsx';
// When set, Studio was launched from a workspace and can navigate back
const WORKSPACE_DIR = (window as unknown as Record<string, unknown>).__RENDIV_WORKSPACE_DIR__ as string | undefined;

const PROJECT_NAME = (window as unknown as Record<string, unknown>).__RENDIV_PROJECT__ as string ?? '';

const ViewToggle: React.FC<{ view: 'editor' | 'tree'; onChange: (v: 'editor' | 'tree') => void }> = ({ view, onChange }) => (
  <div style={tabToggleStyles.container}>
    {(['editor', 'tree'] as const).map((v) => (
      <button
        key={v}
        onClick={() => onChange(v)}
        style={tabToggleStyles.button(view === v)}
      >
        {v === 'editor' ? 'Tracks' : 'Tree'}
      </button>
    ))}
  </div>
);

const StudioApp: React.FC = () => {
  const [compositions, setCompositions] = useState<CompositionEntry[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(() => {
    const hash = window.location.hash.slice(1);
    return hash || null;
  });
  const [viewingAsset, setViewingAsset] = useState<AssetEntry | null>(null);
  const [inputProps, setInputProps] = useState<Record<string, unknown>>({});
  const [playbackRate, setPlaybackRate] = useState(1);
  const [currentFrame, setCurrentFrame] = useState(0);
  const [timelineEntries, setTimelineEntries] = useState<TimelineEntry[]>([]);
  const seekRef = useRef<((frame: number) => void) | null>(null);
  const [timelineHeight, setTimelineHeight] = useState(() => {
    const stored = localStorage.getItem('rendiv-studio:timeline-height');
    return stored ? Number(stored) : 180;
  });
  const isDraggingTimeline = useRef(false);
  const dragStartY = useRef(0);
  const dragStartHeight = useRef(0);

  // Timeline override state
  const [overrides, setOverrides] = useState<Map<string, TimelineOverride>>(new Map());
  const [timelineView, setTimelineView] = useState<'editor' | 'tree'>(() => {
    return (localStorage.getItem('rendiv-studio:timeline-view') as 'editor' | 'tree') || 'editor';
  });
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const selectedIdRef = useRef(selectedId);
  selectedIdRef.current = selectedId;
  const currentFrameRef = useRef(currentFrame);
  currentFrameRef.current = currentFrame;
  const pruneTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Media info state (audio/video source registration from compositions)
  const [mediaInfo, setMediaInfo] = useState<Map<string, { type: 'audio' | 'video'; src: string }>>(new Map());

  // Render queue state (server-driven)
  const [renderJobs, setRenderJobs] = useState<RenderJob[]>([]);
  const hasActiveRef = useRef(false);

  // Right panel state — tabbed panel for Queue and Agent
  const [rightPanel, setRightPanel] = useState<'queue' | 'agent' | null>(() => {
    const stored = localStorage.getItem('rendiv-studio:right-panel');
    if (stored === 'queue' || stored === 'agent') return stored;
    return null;
  });
  const [rightPanelWidth, setRightPanelWidth] = useState(() => {
    const stored = localStorage.getItem('rendiv-studio:right-panel-width');
    return stored ? Number(stored) : 360;
  });
  const isDraggingPanel = useRef(false);
  const panelDragStartX = useRef(0);
  const panelDragStartWidth = useRef(0);

  const handleResizeMouseDown = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    isDraggingTimeline.current = true;
    dragStartY.current = e.clientY;
    dragStartHeight.current = timelineHeight;
  }, [timelineHeight]);

  const handlePanelResizeMouseDown = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    isDraggingPanel.current = true;
    panelDragStartX.current = e.clientX;
    panelDragStartWidth.current = rightPanelWidth;
  }, [rightPanelWidth]);

  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      if (isDraggingTimeline.current) {
        const delta = dragStartY.current - e.clientY;
        setTimelineHeight(Math.max(120, dragStartHeight.current + delta));
      }
      if (isDraggingPanel.current) {
        const delta = panelDragStartX.current - e.clientX;
        setRightPanelWidth(Math.max(280, Math.min(800, panelDragStartWidth.current + delta)));
      }
    };
    const handleMouseUp = () => {
      if (isDraggingTimeline.current) {
        isDraggingTimeline.current = false;
        setTimelineHeight((h) => {
          localStorage.setItem('rendiv-studio:timeline-height', String(h));
          return h;
        });
      }
      if (isDraggingPanel.current) {
        isDraggingPanel.current = false;
        setRightPanelWidth((w) => {
          localStorage.setItem('rendiv-studio:right-panel-width', String(w));
          return w;
        });
      }
    };
    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, []);

  // --- Timeline overrides ---

  // Fetch overrides from server on mount, populate global Map
  useEffect(() => {
    fetch('/__rendiv_api__/timeline/overrides')
      .then((res) => res.ok ? res.json() : { overrides: {} })
      .then((data: { overrides: Record<string, TimelineOverride> }) => {
        const map = new Map<string, TimelineOverride>(Object.entries(data.overrides));
        (window as unknown as Record<string, unknown>).__RENDIV_TIMELINE_OVERRIDES__ = map;
        setOverrides(map);
        // Force re-render of composition tree
        seekRef.current?.(currentFrame);
      })
      .catch(() => {});
  }, []);

  // Listen for external file changes pushed from the server via WebSocket
  useEffect(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const hot = (import.meta as any).hot as { on: (event: string, cb: (...args: any[]) => void) => void; off?: (event: string, cb: (...args: any[]) => void) => void } | undefined;
    if (!hot) return;

    const handler = (data: { overrides: Record<string, TimelineOverride> }) => {
      const map = new Map<string, TimelineOverride>(Object.entries(data.overrides));
      (window as unknown as Record<string, unknown>).__RENDIV_TIMELINE_OVERRIDES__ = map;
      setOverrides(map);
      seekRef.current?.(currentFrame);
    };

    hot.on('rendiv:overrides-update', handler);
    return () => {
      hot.off?.('rendiv:overrides-update', handler);
    };
  }, [currentFrame]);

  // Debounced save to server
  const saveOverridesToServer = useCallback((map: Map<string, TimelineOverride>) => {
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(() => {
      const obj: Record<string, TimelineOverride> = {};
      map.forEach((v, k) => { obj[k] = v; });
      fetch('/__rendiv_api__/timeline/overrides', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ overrides: obj }),
      }).catch(() => {});
    }, 300);
  }, []);
  const saveOverridesToServerRef = useRef(saveOverridesToServer);
  saveOverridesToServerRef.current = saveOverridesToServer;

  const handleOverrideChange = useCallback((namePath: string, override: TimelineOverride) => {
    const w = window as unknown as Record<string, unknown>;
    let map = w.__RENDIV_TIMELINE_OVERRIDES__ as Map<string, TimelineOverride> | undefined;
    if (!map) {
      map = new Map();
      w.__RENDIV_TIMELINE_OVERRIDES__ = map;
    }
    // Merge with existing override so callers that only set timing fields
    // don't wipe position/scale, and vice versa.
    const existing = map.get(namePath);
    const merged = existing ? { ...existing, ...override } : override;
    map.set(namePath, merged);
    setOverrides(new Map(map));
    seekRef.current?.(currentFrameRef.current);
    saveOverridesToServer(map);
  }, [saveOverridesToServer]);

  const handlePositionReset = useCallback((namePath: string) => {
    const w = window as unknown as Record<string, unknown>;
    const map = w.__RENDIV_TIMELINE_OVERRIDES__ as Map<string, TimelineOverride> | undefined;
    if (!map) return;
    const existing = map.get(namePath);
    if (!existing) return;
    // Remove position/scale fields, keep timing fields
    const { x, y, scaleX, scaleY, ...timing } = existing;
    // If only position fields existed, remove the override entirely
    if (Object.keys(timing).length === 0 ||
        (timing.from === undefined && timing.durationInFrames === undefined && timing.trackIndex === undefined)) {
      map.delete(namePath);
    } else {
      map.set(namePath, timing as TimelineOverride);
    }
    setOverrides(new Map(map));
    seekRef.current?.(currentFrameRef.current);
    saveOverridesToServer(map);
  }, [saveOverridesToServer]);

  const handleOverrideRemove = useCallback((namePath: string) => {
    const w = window as unknown as Record<string, unknown>;
    const map = w.__RENDIV_TIMELINE_OVERRIDES__ as Map<string, TimelineOverride> | undefined;
    if (map) {
      map.delete(namePath);
      setOverrides(new Map(map));
      seekRef.current?.(currentFrameRef.current);
      saveOverridesToServer(map);
    }
  }, [saveOverridesToServer]);

  const handleOverridesClear = useCallback(() => {
    const w = window as unknown as Record<string, unknown>;
    const map = w.__RENDIV_TIMELINE_OVERRIDES__ as Map<string, TimelineOverride> | undefined;
    if (map) map.clear();
    setOverrides(new Map());
    seekRef.current?.(currentFrameRef.current);
    fetch('/__rendiv_api__/timeline/overrides', { method: 'DELETE' }).catch(() => {});
  }, []);

  const handleTimelineViewChange = useCallback((view: 'editor' | 'tree') => {
    setTimelineView(view);
    localStorage.setItem('rendiv-studio:timeline-view', view);
  }, []);

  // The edit, if the project has one. Also re-renders Root, so a composition's length follows its edit.
  const { files: editFiles } = useEditFiles();

  // Media info registry: reads from __RENDIV_MEDIA_INFO__ + listens for sync events
  useEffect(() => {
    const readMedia = () => {
      const w = window as unknown as Record<string, unknown>;
      const info = w.__RENDIV_MEDIA_INFO__ as Map<string, { type: 'audio' | 'video'; src: string }> | undefined;
      setMediaInfo(info ? new Map(info) : new Map());
    };
    readMedia();
    document.addEventListener('rendiv:media-sync', readMedia);
    return () => document.removeEventListener('rendiv:media-sync', readMedia);
  }, []);

  // Timeline registry: reads from a shared global Map + listens for sync events.
  // Orphan pruning is debounced to avoid reacting to transient states — when a
  // Sequence effect re-runs (e.g. after an override changes absoluteFrom), React
  // runs the cleanup (which deletes the entry and dispatches sync) before the new
  // effect re-registers it. Without debouncing, the pruning would see the entry
  // as missing during this gap and delete the override.
  useEffect(() => {
    const readEntries = () => {
      const w = window as unknown as Record<string, unknown>;
      const entries = w.__RENDIV_TIMELINE_ENTRIES__ as Map<string, TimelineEntry> | undefined;
      const list = entries ? Array.from(entries.values()) : [];
      setTimelineEntries(list);

      // Debounced orphan pruning — wait for effects to settle
      if (pruneTimerRef.current) clearTimeout(pruneTimerRef.current);
      pruneTimerRef.current = setTimeout(() => {
        const currentSelectedId = selectedIdRef.current;
        const overrideMap = w.__RENDIV_TIMELINE_OVERRIDES__ as Map<string, TimelineOverride> | undefined;
        const currentEntries = w.__RENDIV_TIMELINE_ENTRIES__ as Map<string, TimelineEntry> | undefined;
        const currentList = currentEntries ? Array.from(currentEntries.values()) : [];
        if (overrideMap && overrideMap.size > 0 && currentSelectedId) {
          const prefix = `${currentSelectedId}/`;
          const activeNamePaths = new Set(currentList.map((e) => e.namePath));
          let pruned = false;
          for (const key of overrideMap.keys()) {
            if (key.startsWith(prefix) && !activeNamePaths.has(key)) {
              overrideMap.delete(key);
              pruned = true;
            }
          }
          if (pruned) {
            setOverrides(new Map(overrideMap));
            saveOverridesToServerRef.current(overrideMap);
          }
        }
      }, 500);
    };
    readEntries();
    document.addEventListener('rendiv:timeline-sync', readEntries);
    return () => {
      document.removeEventListener('rendiv:timeline-sync', readEntries);
      if (pruneTimerRef.current) clearTimeout(pruneTimerRef.current);
    };
  }, []);

  const handleTimelineSeek = useCallback((frame: number) => {
    seekRef.current?.(frame);
  }, []);

  const registerComposition = useCallback((comp: CompositionEntry) => {
    setCompositions((prev) => {
      const existing = prev.findIndex((c) => c.id === comp.id);
      if (existing >= 0) {
        const next = [...prev];
        next[existing] = comp;
        return next;
      }
      return [...prev, comp];
    });
  }, []);

  const unregisterComposition = useCallback((id: string) => {
    setCompositions((prev) => prev.filter((c) => c.id !== id));
  }, []);

  const managerValue = useMemo(
    () => ({
      compositions,
      registerComposition,
      unregisterComposition,
      currentCompositionId: selectedId,
      setCurrentCompositionId: setSelectedId,
      inputProps,
    }),
    [compositions, registerComposition, unregisterComposition, selectedId, inputProps],
  );

  // Auto-select composition from URL hash, or fall back to first
  useEffect(() => {
    if (compositions.length === 0) return;
    if (selectedId !== null && compositions.some((c: CompositionEntry) => c.id === selectedId)) return;
    // Hash composition no longer exists or no selection — fall back to first
    setSelectedId(compositions[0].id);
  }, [compositions, selectedId]);

  // Sync URL hash when selection changes
  useEffect(() => {
    if (selectedId) {
      window.location.hash = selectedId;
    }
  }, [selectedId]);

  // Listen for browser back/forward navigation
  useEffect(() => {
    const handleHashChange = () => {
      const hash = window.location.hash.slice(1);
      if (hash) setSelectedId(hash);
    };
    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, []);

  // Reset input props when switching compositions
  useEffect(() => {
    setInputProps({});
    setPlaybackRate(1);
  }, [selectedId]);

  const selectedComposition = compositions.find((c) => c.id === selectedId) ?? null;

  // --- Shots room and Edit room ---

  // The composition that plays an edit has a room of its own. Which one it is shows as soon as it is on screen,
  // and is remembered so the way back from a shot leads there.
  const editInfo = useEditInfo();
  const [editId, setEditId] = useState(() => localStorage.getItem('rendiv-studio:edit'));
  const [memory] = useState(() => recallMemory(PROJECT_NAME));
  const editRoomMemory = useRef(memory);
  const lastShotId = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (getEditInfo() && selectedId) {
      setEditId(selectedId);
      localStorage.setItem('rendiv-studio:edit', selectedId);
    }
  }, [editInfo, selectedId]);
  const handleNoEdit = useCallback(() => {
    setEditId(null);
    localStorage.removeItem('rendiv-studio:edit');
  }, []);
  const inEditRoom = !viewingAsset && selectedComposition !== null && selectedId === editId;
  if (selectedId && selectedId !== editId) lastShotId.current = selectedId;

  const compositionNames = compositions.map((c) => c.id).join('\n');
  const shotNames = useMemo(
    () => new Set(compositionNames.split('\n').filter((id) => id && id !== editId)),
    [compositionNames, editId],
  );
  const handleShots = useCallback((name?: string) => {
    const last = lastShotId.current;
    setSelectedId(name ?? (last && shotNames.has(last) ? last : [...shotNames][0]));
  }, [shotNames]);
  const hasRooms = editFiles.size > 0 && editId !== null && compositions.some((c) => c.id === editId);

  // Stable callback for sidebar selection (avoids re-creating on every render)
  const handleSidebarSelect = useCallback((id: string) => {
    setViewingAsset(null);
    setSelectedId(id);
  }, []);

  // --- Render queue (server-driven) ---

  // Poll server for job state
  useEffect(() => {
    hasActiveRef.current = renderJobs.some((j) =>
      j.status === 'queued' || j.status === 'bundling' || j.status === 'rendering' || j.status === 'encoding'
    );
  }, [renderJobs]);

  useEffect(() => {
    let timeoutId: ReturnType<typeof setTimeout>;
    let cancelled = false;

    const poll = async () => {
      try {
        const res = await fetch('/__rendiv_api__/render/queue');
        if (res.ok) {
          const data = await res.json();
          if (!cancelled) {
            setRenderJobs((prev) => {
              // Only update if jobs actually changed to avoid unnecessary re-renders
              if (prev.length === data.jobs.length &&
                  JSON.stringify(prev) === JSON.stringify(data.jobs)) return prev;
              return data.jobs;
            });
          }
        }
      } catch {
        // server unreachable, ignore
      }
      if (!cancelled) {
        timeoutId = setTimeout(poll, hasActiveRef.current ? 500 : 1000);
      }
    };

    poll();
    return () => { cancelled = true; clearTimeout(timeoutId); };
  }, []);

  const [showRenderModal, setShowRenderModal] = useState(false);

  const handleOpenRenderModal = useCallback(() => {
    if (!selectedComposition) return;
    setShowRenderModal(true);
  }, [selectedComposition]);

  const handleAddRender = useCallback((settings: RenderSettings) => {
    if (!selectedComposition) return;
    setShowRenderModal(false);
    fetch('/__rendiv_api__/render/queue', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        compositionId: selectedComposition.id,
        compositionName: selectedComposition.id,
        renderType: settings.renderType,
        codec: settings.codec,
        outputPath: settings.outputPath,
        inputProps: { ...selectedComposition.defaultProps, ...inputProps },
        totalFrames: settings.renderType === 'still' ? 1 : selectedComposition.durationInFrames,
        crf: settings.crf,
        concurrency: settings.concurrency,
        imageFormat: settings.imageFormat,
        jpegQuality: settings.jpegQuality,
        encodingPreset: settings.encodingPreset,
        videoEncoder: settings.videoEncoder,
        gl: settings.gl,
        profiling: settings.profiling,
        frame: settings.frame,
      }),
    });
    setRightPanel('queue');
    localStorage.setItem('rendiv-studio:right-panel-tab', 'queue');
  }, [selectedComposition, inputProps]);

  const handleCancelJob = useCallback((jobId: string) => {
    fetch(`/__rendiv_api__/render/queue/${jobId}/cancel`, { method: 'POST' });
  }, []);

  const handleRemoveJob = useCallback((jobId: string) => {
    fetch(`/__rendiv_api__/render/queue/${jobId}`, { method: 'DELETE' });
  }, []);

  const handleDownloadJob = useCallback((jobId: string) => {
    window.open(`/__rendiv_api__/render/queue/${jobId}/download`, '_blank');
  }, []);

  const handleClearFinished = useCallback(() => {
    fetch('/__rendiv_api__/render/queue/clear', { method: 'POST' });
  }, []);

  const handleBackToWorkspace = useCallback(() => {
    if (!WORKSPACE_DIR) return;
    fetch('/__rendiv_api__/workspace/back', { method: 'POST' }).catch(() => {});
    // Server will restart in workspace picker mode; Vite HMR will reconnect + reload
  }, []);

  const handleTogglePanel = useCallback(() => {
    setRightPanel((prev) => {
      if (prev !== null) {
        // Close panel
        localStorage.setItem('rendiv-studio:right-panel', '');
        return null;
      }
      // Open to last active tab (default 'queue')
      const tab = (localStorage.getItem('rendiv-studio:right-panel-tab') as 'queue' | 'agent') || 'queue';
      localStorage.setItem('rendiv-studio:right-panel', tab);
      return tab;
    });
  }, []);

  const queueCount = renderJobs.filter((j) =>
    j.status === 'queued' || j.status === 'bundling' || j.status === 'rendering' || j.status === 'encoding'
  ).length;

  // Re-read root component whenever setRootComponent is called (e.g. HMR re-execution)
  const [rootVersion, setRootVersion] = useState(getRootComponentVersion);
  useEffect(() => onRootComponentChange(() => setRootVersion(getRootComponentVersion())), []);
  const Root = getRootComponent();

  return (
    <div style={layoutStyles.root}>
      <style dangerouslySetInnerHTML={{ __html: scrollbarCSS }} />
      {!inEditRoom && <TopBar
        composition={selectedComposition}
        entryPoint={ENTRY_POINT}
        onRender={handleOpenRenderModal}
        queueCount={queueCount}
        panelOpen={rightPanel !== null}
        onTogglePanel={handleTogglePanel}
        workspaceDir={WORKSPACE_DIR}
        onBackToWorkspace={handleBackToWorkspace}
        rooms={hasRooms && <Rooms room="shots" onChange={(room) => { if (room === 'edit') handleSidebarSelect(editId); }} />}
      />}

      <div style={layoutStyles.body}>
        {!inEditRoom && <Sidebar
          compositions={compositions}
          selectedId={selectedId}
          onSelect={handleSidebarSelect}
          selectedAssetPath={viewingAsset?.path ?? null}
          onAssetSelect={setViewingAsset}
        />}

        {inEditRoom ? (
          <ErrorBoundary fallbackLabel="Edit">
            <EditRoom
              composition={selectedComposition}
              inputProps={inputProps}
              projectName={PROJECT_NAME}
              memory={editRoomMemory}
              active={!showRenderModal}
              queueCount={queueCount}
              openable={shotNames}
              onShots={shotNames.size > 0 ? handleShots : undefined}
              onExport={handleOpenRenderModal}
              onTogglePanel={handleTogglePanel}
              onBackToWorkspace={WORKSPACE_DIR ? handleBackToWorkspace : undefined}
              onNoEdit={handleNoEdit}
            />
          </ErrorBoundary>
        ) : viewingAsset ? (
          <AssetPreview
            asset={viewingAsset}
            onClose={() => setViewingAsset(null)}
          />
        ) : selectedComposition ? (
          <ErrorBoundary fallbackLabel="Composition">
            <Preview
              composition={selectedComposition}
              inputProps={inputProps}
              playbackRate={playbackRate}
              onPlaybackRateChange={setPlaybackRate}
              onInputPropsChange={setInputProps}
              onFrameUpdate={setCurrentFrame}
              seekRef={seekRef}
              overrides={overrides}
              onOverrideChange={handleOverrideChange}
              onPositionReset={handlePositionReset}
              timelineEntries={timelineEntries}
            />
          </ErrorBoundary>
        ) : (
          <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', color: colors.textSecondary }}>
            {compositions.length === 0 ? 'Loading compositions...' : 'Select a composition'}
          </div>
        )}

        {/* Right panel — tabbed: Queue / Agent */}
        {rightPanel !== null && (
          <div className={inEditRoom ? 'er-side-panel' : undefined} style={{ ...rightPanelStyle, width: rightPanelWidth, minWidth: 280 }}>
            <div
              style={panelResizeHandleStyle}
              onMouseDown={handlePanelResizeMouseDown}
            />
            <div style={tabBarStyle}>
              <div style={{ display: 'flex', gap: 2, padding: 2, backgroundColor: colors.bg, borderRadius: 6 }}>
                {(['queue', 'agent'] as const).map((tab) => (
                  <button
                    key={tab}
                    onClick={() => {
                      setRightPanel(tab);
                      localStorage.setItem('rendiv-studio:right-panel', tab);
                      localStorage.setItem('rendiv-studio:right-panel-tab', tab);
                    }}
                    style={{
                      padding: '3px 10px',
                      fontSize: 11,
                      fontWeight: 500,
                      border: 'none',
                      borderRadius: 4,
                      cursor: 'pointer',
                      backgroundColor: rightPanel === tab ? colors.accentBg : 'transparent',
                      color: rightPanel === tab ? colors.textPrimary : colors.textSecondary,
                      fontFamily: fonts.sans,
                    }}
                  >
                    {tab === 'queue' ? 'Queue' : 'Agent'}
                    {tab === 'queue' && queueCount > 0 && (
                      <span style={{ marginLeft: 4, color: colors.accent, fontWeight: 600 }}>({queueCount})</span>
                    )}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => {
                  setRightPanel(null);
                  localStorage.setItem('rendiv-studio:right-panel', '');
                }}
                style={tabCloseStyle}
                title="Close panel"
              >
                {'\u2715'}
              </button>
            </div>
            <div style={{ display: rightPanel === 'queue' ? 'flex' : 'none', flex: 1, flexDirection: 'column' as const, overflow: 'hidden' }}>
              <RenderQueue
                jobs={renderJobs}
                onCancel={handleCancelJob}
                onRemove={handleRemoveJob}
                onDownload={handleDownloadJob}
                onClear={handleClearFinished}
              />
            </div>
            <div style={{ display: rightPanel === 'agent' ? 'flex' : 'none', flex: 1, flexDirection: 'column' as const, overflow: 'hidden' }}>
              <Terminal open={rightPanel === 'agent'} />
            </div>
          </div>
        )}
      </div>

      {/* Timeline — full-width resizable row (hidden when previewing an asset) */}
      {selectedComposition && !viewingAsset && !inEditRoom && (
        <div style={{ ...layoutStyles.timeline, height: timelineHeight }}>
          <div
            style={layoutStyles.timelineResizeHandle}
            onMouseDown={handleResizeMouseDown}
          />
          <div style={{ flex: 1, overflow: 'auto' }}>
            {timelineView === 'editor' ? (
              <TimelineEditor
                entries={timelineEntries}
                currentFrame={currentFrame}
                totalFrames={selectedComposition.durationInFrames}
                fps={selectedComposition.fps}
                compositionName={selectedComposition.id}
                onSeek={handleTimelineSeek}
                overrides={overrides}
                onOverrideChange={handleOverrideChange}
                onOverrideRemove={handleOverrideRemove}
                onOverridesClear={handleOverridesClear}
                view={timelineView}
                onViewChange={handleTimelineViewChange}
                mediaInfo={mediaInfo}
              />
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
                <div style={{ display: 'flex', justifyContent: 'flex-end', padding: '4px 8px', backgroundColor: colors.surface }}>
                  <ViewToggle view={timelineView} onChange={handleTimelineViewChange} />
                </div>
                <div style={{ flex: 1, overflow: 'auto' }}>
                  <Timeline
                    entries={timelineEntries}
                    currentFrame={currentFrame}
                    totalFrames={selectedComposition.durationInFrames}
                    fps={selectedComposition.fps}
                    onSeek={handleTimelineSeek}
                    compositionName={selectedComposition.id}
                  />
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Hidden: render Root to trigger composition registration via useEffect */}
      <CompositionManagerContext.Provider value={managerValue}>
        <ErrorBoundary fallbackLabel="Root Component">
          <div style={{ display: 'none' }}>
            {Root ? <Root /> : null}
          </div>
        </ErrorBoundary>
      </CompositionManagerContext.Provider>

      {showRenderModal && selectedComposition && (
        <RenderSettingsModal
          composition={selectedComposition}
          inputProps={inputProps}
          currentFrame={currentFrame}
          onSubmit={handleAddRender}
          onClose={() => setShowRenderModal(false)}
        />
      )}
    </div>
  );
};

const rightPanelStyle: React.CSSProperties = {
  position: 'relative',
  height: '100%',
  backgroundColor: colors.surface,
  display: 'flex',
  flexDirection: 'column',
  flexShrink: 0,
};

const panelResizeHandleStyle: React.CSSProperties = {
  position: 'absolute',
  top: 0,
  left: 0,
  width: 4,
  height: '100%',
  cursor: 'col-resize',
  zIndex: 10,
};

const tabBarStyle: React.CSSProperties = {
  display: 'flex',
  justifyContent: 'space-between',
  alignItems: 'center',
  padding: '6px 8px',
  flexShrink: 0,
};

const tabCloseStyle: React.CSSProperties = {
  background: 'none',
  border: 'none',
  color: colors.textSecondary,
  cursor: 'pointer',
  fontSize: 12,
  padding: '2px 4px',
};

export function createStudioApp(container: HTMLElement | null): void {
  if (!container) {
    throw new Error('Rendiv Studio: Could not find #root element');
  }
  createRoot(container).render(<StudioApp />);
}
