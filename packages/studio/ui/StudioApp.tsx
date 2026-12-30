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
import { CodeProblem } from './CodeProblem';
import { ErrorBoundary } from './ErrorBoundary';
import { RenderQueue, type RenderJob } from './RenderQueue';
import { RenderSettingsModal, type RenderSettings } from './RenderSettingsModal';
import { Terminal } from './Terminal';
import { EditRoom, recallMemory } from './edit/EditRoom';
import { editStore, getEditInfo, useEditFiles, useEditInfo } from './edit/use-edits';
import { placeSections, type Selection } from './edit/sections';
import type { LayerStore } from './shots/Layers';
import { baseName, shotClips } from './shots/shots';
import { ShotsRoom } from './shots/ShotsRoom';
import { layoutStyles, scrollbarCSS, colors, fonts } from './styles';

// Read the entry point from the generated code's data attribute (set by studio-entry-code)
const ENTRY_POINT = (window as unknown as Record<string, unknown>).__RENDIV_STUDIO_ENTRY__ as string ?? 'src/index.tsx';
// When set, Studio was launched from a workspace and can navigate back
const WORKSPACE_DIR = (window as unknown as Record<string, unknown>).__RENDIV_WORKSPACE_DIR__ as string | undefined;

const PROJECT_NAME = (window as unknown as Record<string, unknown>).__RENDIV_PROJECT__ as string ?? '';

/** What the panel on the right shows. */
type Panel = 'queue' | 'terminal';

const StudioApp: React.FC = () => {
  const [compositions, setCompositions] = useState<CompositionEntry[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(() => {
    const hash = window.location.hash.slice(1);
    return hash || null;
  });
  const [inputProps, setInputProps] = useState<Record<string, unknown>>({});
  /** Frame on screen, in frames of what is playing. */
  const frameRef = useRef(0);
  const [timelineEntries, setTimelineEntries] = useState<TimelineEntry[]>([]);
  const seekRef = useRef<((frame: number) => void) | null>(null);
  // Timeline override state
  const [overrides, setOverrides] = useState<Map<string, TimelineOverride>>(new Map());
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** The composition that plays by itself, if one does. */
  const aloneRef = useRef<string | null>(null);
  const pruneTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Media info state (audio/video source registration from compositions)
  const [mediaInfo, setMediaInfo] = useState<Map<string, { type: 'audio' | 'video'; src: string }>>(new Map());

  // Render queue state (server-driven)
  const [renderJobs, setRenderJobs] = useState<RenderJob[]>([]);
  const hasActiveRef = useRef(false);

  // Right panel state — tabbed panel for the queue and the terminal
  const [rightPanel, setRightPanel] = useState<Panel | null>(() => {
    const stored = localStorage.getItem('rendiv-studio:right-panel');
    if (stored === 'queue' || stored === 'terminal') return stored;
    return null;
  });
  const [rightPanelWidth, setRightPanelWidth] = useState(() => {
    const stored = localStorage.getItem('rendiv-studio:right-panel-width');
    return stored ? Number(stored) : 360;
  });
  const isDraggingPanel = useRef(false);
  const panelDragStartX = useRef(0);
  const panelDragStartWidth = useRef(0);

  const handlePanelResizeMouseDown = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    isDraggingPanel.current = true;
    panelDragStartX.current = e.clientX;
    panelDragStartWidth.current = rightPanelWidth;
  }, [rightPanelWidth]);

  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      if (isDraggingPanel.current) {
        const delta = panelDragStartX.current - e.clientX;
        setRightPanelWidth(Math.max(280, Math.min(800, panelDragStartWidth.current + delta)));
      }
    };
    const handleMouseUp = () => {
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
        seekRef.current?.(frameRef.current);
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
      seekRef.current?.(frameRef.current);
    };

    hot.on('rendiv:overrides-update', handler);
    return () => {
      hot.off?.('rendiv:overrides-update', handler);
    };
  }, []);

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
    seekRef.current?.(frameRef.current);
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
    seekRef.current?.(frameRef.current);
    saveOverridesToServer(map);
  }, [saveOverridesToServer]);

  const handleOverrideRemove = useCallback((namePath: string) => {
    const w = window as unknown as Record<string, unknown>;
    const map = w.__RENDIV_TIMELINE_OVERRIDES__ as Map<string, TimelineOverride> | undefined;
    if (map) {
      map.delete(namePath);
      setOverrides(new Map(map));
      seekRef.current?.(frameRef.current);
      saveOverridesToServer(map);
    }
  }, [saveOverridesToServer]);

  const handleOverridesClear = useCallback(() => {
    const w = window as unknown as Record<string, unknown>;
    const map = w.__RENDIV_TIMELINE_OVERRIDES__ as Map<string, TimelineOverride> | undefined;
    if (map) map.clear();
    setOverrides(new Map());
    seekRef.current?.(frameRef.current);
    fetch('/__rendiv_api__/timeline/overrides', { method: 'DELETE' }).catch(() => {});
  }, []);

  // The edit, if the project has one. Also re-renders Root, so a composition's length follows its edit.
  const { files: editFiles, loaded: editsLoaded } = useEditFiles();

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
        // In the video, a shot's layers come and go with the playhead. Only by itself all of them are there.
        const currentSelectedId = aloneRef.current;
        const overrideMap = w.__RENDIV_TIMELINE_OVERRIDES__ as Map<string, TimelineOverride> | undefined;
        const currentEntries = w.__RENDIV_TIMELINE_ENTRIES__ as Map<string, TimelineEntry> | undefined;
        const currentList = currentEntries ? Array.from(currentEntries.values()) : [];
        if (overrideMap && overrideMap.size > 0 && currentSelectedId && currentList.length > 0) {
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

  const layers = useMemo<LayerStore>(() => ({
    entries: timelineEntries,
    overrides,
    mediaInfo,
    onChange: handleOverrideChange,
    onRemove: handleOverrideRemove,
    onClear: handleOverridesClear,
    onPositionReset: handlePositionReset,
  }), [timelineEntries, overrides, mediaInfo, handleOverrideChange, handleOverrideRemove, handleOverridesClear, handlePositionReset]);
  const handleAlone = useCallback((id: string | null) => { aloneRef.current = id; }, []);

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

  // The composition that plays an edit has a room of its own. Which one it is shows as soon as it is on screen,
  // and is remembered so the way back from a shot leads there.
  const editInfo = useEditInfo();
  const [editId, setEditId] = useState(() => localStorage.getItem('rendiv-studio:edit'));
  // Between two rooms, or while a shot is broken, there may be no edit on screen. The last one still counts.
  const editInfoRef = useRef(editInfo);
  if (editInfo) editInfoRef.current = editInfo;
  const lastEditInfo = editInfoRef.current;
  /** True when no composition plays an edit. */
  const [searched, setSearched] = useState(false);

  // Auto-select composition from URL hash, or fall back to first
  useEffect(() => {
    if (compositions.length === 0) return;
    if (selectedId !== null && compositions.some((c: CompositionEntry) => c.id === selectedId)) return;
    // It may be a shot of the edit, which shows once the edit is known.
    if (selectedId !== null && (!editsLoaded || (lastEditInfo ? Object.hasOwn(lastEditInfo.shots, selectedId) : editFiles.size > 0 && !searched))) return;
    // Hash composition no longer exists or no selection — fall back to first
    setSelectedId(compositions[0].id);
  }, [compositions, selectedId, editsLoaded, editFiles, lastEditInfo, searched]);

  // Sync URL hash when selection changes
  useEffect(() => {
    if (!selectedId) return;
    // Another take is no step for the back button.
    if (baseName(window.location.hash.slice(1)) === baseName(selectedId)) history.replaceState(null, '', `#${selectedId}`);
    else window.location.hash = selectedId;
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
  }, [selectedId]);

  const selectedComposition = compositions.find((c) => c.id === selectedId) ?? null;

  // --- Shots room and Edit room ---

  const [memory] = useState(() => recallMemory(PROJECT_NAME));
  const editRoomMemory = useRef(memory);
  useLayoutEffect(() => {
    // In the Shots room the edit may be there for the voice and the neighbours of a shot.
    if (getEditInfo() && selectedId && (editId === null || !compositions.some((c) => c.id === editId)) && compositions.some((c) => c.id === selectedId)) setEditId(selectedId);
  }, [editInfo, selectedId, editId, compositions]);
  useEffect(() => {
    if (editId !== null) localStorage.setItem('rendiv-studio:edit', editId);
  }, [editId]);
  const handleNoEdit = useCallback(() => {
    setEditId(null);
    localStorage.removeItem('rendiv-studio:edit');
  }, []);
  const handleFindEdit = useCallback((id: string | null) => {
    if (id === null) setSearched(true);
    else setEditId(id);
  }, []);
  const inEditRoom = selectedComposition !== null && selectedId === editId;

  const hasShots = lastEditInfo !== undefined && (Object.keys(lastEditInfo.shots).length > 0 || compositions.length > 1);
  const handleShots = useCallback((open?: { clip: Selection }) => {
    const clips = shotClips(placeSections(getEditInfo()!.sections));
    const { frame } = editRoomMemory.current;
    // The clip that was asked for, else the shot at the playhead, else the next one.
    const found = open
      ? clips.find(({ placed, clip }) => placed.edit.section === open.clip.section && clip.id === open.clip.id)
      : clips.find(({ start, clip }) => frame < start + clip.len) ?? clips.at(-1);
    editRoomMemory.current.open = found ? { section: found.placed.edit.section, id: found.clip.id } : null;
    setSelectedId(found?.clip.shot ?? Object.keys(getEditInfo()!.shots)[0] ?? compositions.find((c) => c.id !== editId)!.id);
  }, [compositions, editId]);
  const hasRooms = editId !== null && compositions.some((c) => c.id === editId);
  const handleEdit = useCallback(() => setSelectedId(editId), [editId]);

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

  /** What the export dialog is open for. */
  const [exporting, setExporting] = useState<{ composition: CompositionEntry; props: Record<string, unknown>; frame: number } | null>(null);
  const handleExport = useCallback((composition: CompositionEntry, props: Record<string, unknown>) => {
    setExporting({ composition, props, frame: Math.min(frameRef.current, composition.durationInFrames - 1) });
  }, []);

  const openPanel = useCallback((panel: Panel | null) => {
    setRightPanel(panel);
    localStorage.setItem('rendiv-studio:right-panel', panel ?? '');
  }, []);

  const handleAddRender = async (settings: RenderSettings) => {
    const { composition, props } = exporting!;
    setExporting(null);
    // The export reads the edit from its files.
    await editStore.saved();
    fetch('/__rendiv_api__/render/queue', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        compositionId: composition.id,
        compositionName: composition.id,
        renderType: settings.renderType,
        codec: settings.codec,
        outputPath: settings.outputPath,
        inputProps: { ...composition.defaultProps, ...props },
        totalFrames: settings.renderType === 'still' ? 1 : composition.durationInFrames,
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
    openPanel('queue');
  };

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
      <div style={layoutStyles.body}>
        <ErrorBoundary key={inEditRoom ? 'edit' : 'shots'} fallbackLabel="Studio">
          {inEditRoom ? (
            <EditRoom
              composition={selectedComposition}
              inputProps={inputProps}
              projectName={PROJECT_NAME}
              memory={editRoomMemory}
              active={!exporting}
              queueCount={queueCount}
              onShots={hasShots ? handleShots : undefined}
              onExport={() => handleExport(selectedComposition, inputProps)}
              onPanel={openPanel}
              onBackToWorkspace={WORKSPACE_DIR ? handleBackToWorkspace : undefined}
              onNoEdit={handleNoEdit}
            />
          ) : (
            <ShotsRoom
              compositions={compositions}
              selectedId={selectedId}
              onSelect={setSelectedId}
              editId={editId}
              info={lastEditInfo}
              hasEditFiles={editFiles.size > 0}
              onFindEdit={handleFindEdit}
              inputProps={inputProps}
              onInputPropsChange={setInputProps}
              projectName={PROJECT_NAME}
              entryPoint={ENTRY_POINT}
              memory={editRoomMemory}
              active={!exporting}
              queueCount={queueCount}
              covered={rightPanel !== null}
              layers={layers}
              onAlone={handleAlone}
              seekRef={seekRef}
              frameRef={frameRef}
              onEdit={hasRooms ? handleEdit : undefined}
              onExport={handleExport}
              onPanel={openPanel}
              onBackToWorkspace={WORKSPACE_DIR ? handleBackToWorkspace : undefined}
            />
          )}
        </ErrorBoundary>
        <CodeProblem />

        {/* Right panel — tabbed: Queue / Terminal */}
        {rightPanel !== null && (
          <div className="er-side-panel" style={{ ...rightPanelStyle, width: rightPanelWidth, minWidth: 280 }}>
            <div
              style={panelResizeHandleStyle}
              onMouseDown={handlePanelResizeMouseDown}
            />
            <div style={tabBarStyle}>
              <div style={{ display: 'flex', gap: 2, padding: 2, backgroundColor: colors.bg, borderRadius: 6 }}>
                {(['queue', 'terminal'] as const).map((tab) => (
                  <button
                    key={tab}
                    onClick={() => openPanel(tab)}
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
                    {tab === 'queue' ? 'Queue' : 'Terminal'}
                    {tab === 'queue' && queueCount > 0 && (
                      <span style={{ marginLeft: 4, color: colors.accent, fontWeight: 600 }}>({queueCount})</span>
                    )}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => openPanel(null)}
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
            <div style={{ display: rightPanel === 'terminal' ? 'flex' : 'none', flex: 1, flexDirection: 'column' as const, overflow: 'hidden' }}>
              <Terminal open={rightPanel === 'terminal'} />
            </div>
          </div>
        )}
      </div>

      {/* Hidden: render Root to trigger composition registration via useEffect */}
      <CompositionManagerContext.Provider value={managerValue}>
        <ErrorBoundary fallbackLabel="Root Component">
          <div style={{ display: 'none' }}>
            {Root ? <Root /> : null}
          </div>
        </ErrorBoundary>
      </CompositionManagerContext.Provider>

      {exporting && (
        <RenderSettingsModal
          composition={exporting.composition}
          inputProps={exporting.props}
          currentFrame={exporting.frame}
          onSubmit={handleAddRender}
          onClose={() => setExporting(null)}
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

const started = new WeakSet<HTMLElement>();

export function createStudioApp(container: HTMLElement | null): void {
  if (!container) {
    throw new Error('Rendiv Studio: Could not find #root element');
  }
  // Runs again after some hot updates. The Studio stays as it is.
  if (started.has(container)) return;
  started.add(container);
  createRoot(container).render(<StudioApp />);
}
