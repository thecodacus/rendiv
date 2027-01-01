import React, { useEffect, useState } from 'react';
import type { TimelineEntry, TimelineOverride } from '@rendiv/core';
import type { Playhead } from './edit/EditTimeline';
import { colors, fonts } from './styles';
import { usePreviewDrag, type HandleType } from './use-preview-drag';

interface PositionOverlayProps {
  /** Size of the picture on screen and in the composition. */
  width: number;
  height: number;
  compositionWidth: number;
  compositionHeight: number;
  playhead: Playhead;
  timelineEntries: TimelineEntry[];
  overrides: Map<string, TimelineOverride>;
  onOverrideChange: (namePath: string, override: TimelineOverride) => void;
  onPositionReset: (namePath: string) => void;
}

// Block colors — same palette as TimelineEditor
const BLOCK_COLORS = [
  '#0088cc', '#28c840', '#8957e5', '#e05252',
  '#d4a017', '#1a9f4a', '#7c3aed', '#c73838',
];

function getCursorForHandle(handle: HandleType): string {
  switch (handle) {
    case 'move': return 'move';
    case 'scale-tl': case 'scale-br': return 'nwse-resize';
    case 'scale-tr': case 'scale-bl': return 'nesw-resize';
    default: return 'default';
  }
}

/** Boxes over the picture to move and scale its layers. */
export const PositionOverlay: React.FC<PositionOverlayProps> = ({
  width, height, compositionWidth, compositionHeight, playhead, timelineEntries, overrides, onOverrideChange, onPositionReset,
}) => {
  const [currentFrame, setCurrentFrame] = useState(playhead.frame);
  useEffect(() => playhead.subscribe(setCurrentFrame), [playhead]);
  const playerScale = width / compositionWidth;
  const {
    handleMouseDown,
    handleOverlayMouseMove,
    handleOverlayMouseLeave,
    hoveredNamePath,
    draggingNamePath,
    handleType,
    visibleEntries,
  } = usePreviewDrag({
    timelineEntries,
    overrides,
    currentFrame,
    compositionWidth,
    compositionHeight,
    playerScale,
    enabled: true,
    onOverrideChange,
  });

  return (
    <div
      style={{ position: 'absolute', top: 0, left: 0, width, height, cursor: getCursorForHandle(handleType), zIndex: 10 }}
      onMouseDown={handleMouseDown}
      onMouseMove={handleOverlayMouseMove}
      onMouseLeave={handleOverlayMouseLeave}
    >
      {visibleEntries.map((ve, i) => {
        const bx = ve.x * playerScale;
        const by = ve.y * playerScale;
        const bw = ve.w * playerScale;
        const bh = ve.h * playerScale;
        const isHovered = ve.namePath === hoveredNamePath;
        const isDragging = ve.namePath === draggingNamePath;
        const isActive = isHovered || isDragging;
        const color = BLOCK_COLORS[ve.trackIndex % BLOCK_COLORS.length];
        const veOverride = overrides.get(ve.namePath);
        const hasPosition = veOverride && (
          (veOverride.x !== undefined && veOverride.x !== 0) ||
          (veOverride.y !== undefined && veOverride.y !== 0) ||
          (veOverride.scaleX !== undefined && veOverride.scaleX !== 1) ||
          (veOverride.scaleY !== undefined && veOverride.scaleY !== 1)
        );

        return (
          <div key={ve.namePath}>
            {/* Bounding box */}
            <div
              style={{
                position: 'absolute',
                left: bx,
                top: by,
                width: bw,
                height: bh,
                border: `${isActive ? 2 : 1}px solid ${color}`,
                backgroundColor: isActive ? `${color}18` : 'transparent',
                borderRadius: 2,
                pointerEvents: 'none',
                boxSizing: 'border-box',
              }}
            >
              {/* Name label + info */}
              <div
                style={{
                  position: 'absolute',
                  top: 2,
                  left: 4,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 4,
                  pointerEvents: 'none',
                }}
              >
                <span
                  style={{
                    fontSize: 10,
                    fontWeight: 500,
                    color: '#fff',
                    backgroundColor: color,
                    padding: '1px 5px',
                    borderRadius: 3,
                    whiteSpace: 'nowrap',
                    opacity: isActive ? 1 : 0.7,
                  }}
                >
                  {ve.name}
                  {isActive && veOverride && (
                    <span style={{ marginLeft: 6, fontSize: 9, opacity: 0.8 }}>
                      {veOverride.x ?? 0}, {veOverride.y ?? 0}
                      {(veOverride.scaleX !== undefined && veOverride.scaleX !== 1) ||
                      (veOverride.scaleY !== undefined && veOverride.scaleY !== 1)
                        ? ` ${Math.round((veOverride.scaleX ?? 1) * 100)}%x${Math.round((veOverride.scaleY ?? 1) * 100)}%`
                        : ''}
                    </span>
                  )}
                </span>
                {isActive && hasPosition && (
                  <button
                    style={resetOverlayBtnStyle}
                    onMouseDown={(e) => {
                      e.stopPropagation();
                      onPositionReset(ve.namePath);
                    }}
                    title="Reset position & scale"
                  >
                    Reset
                  </button>
                )}
              </div>
            </div>

            {/* Corner handles (only on active entry) */}
            {isActive && (
              <>
                <CornerHandle x={bx} y={by} color={color} />
                <CornerHandle x={bx + bw} y={by} color={color} />
                <CornerHandle x={bx} y={by + bh} color={color} />
                <CornerHandle x={bx + bw} y={by + bh} color={color} />
              </>
            )}
          </div>
        );
      })}
    </div>
  );
};

// Small square handle rendered at corners of the bounding box
const CornerHandle: React.FC<{ x: number; y: number; color: string }> = ({ x, y, color }) => (
  <div
    style={{
      position: 'absolute',
      left: x - 4,
      top: y - 4,
      width: 8,
      height: 8,
      backgroundColor: color,
      border: '1px solid #fff',
      borderRadius: 1,
      pointerEvents: 'none',
      boxSizing: 'border-box',
    }}
  />
);

const resetOverlayBtnStyle: React.CSSProperties = {
  pointerEvents: 'auto',
  padding: '1px 5px',
  fontSize: 9,
  fontWeight: 500,
  color: colors.error,
  backgroundColor: 'rgba(248,81,73,0.15)',
  border: 'none',
  borderRadius: 3,
  cursor: 'pointer',
  fontFamily: fonts.sans,
  whiteSpace: 'nowrap',
};
