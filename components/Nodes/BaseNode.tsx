
import React, { useState } from 'react';
import { NodeData, NodeType } from '../../types';
import { Icons } from '../Icons';

export const PORT_OUTSIDE_OFFSET = 32;
const PORT_RAIL_WIDTH = 64;
const PORT_SIZE = 36;
const PORT_MIN_OFFSET_X = 24;
const PORT_MAX_OFFSET_X = 40;
const PORT_MAX_VERTICAL_OFFSET = 44;
const PORT_MAX_VERTICAL_RATIO = 0.14;

const clamp = (val: number, min: number, max: number) => Math.min(max, Math.max(min, val));

export const getPortVerticalBounds = (height: number) => {
  const centerY = height / 2;
  const maxOffset = Math.min(PORT_MAX_VERTICAL_OFFSET, Math.max(12, height * PORT_MAX_VERTICAL_RATIO));
  return { minY: centerY - maxOffset, maxY: centerY + maxOffset };
};

export const getClampedPortY = (height: number, ratio?: number) => {
  const { minY, maxY } = getPortVerticalBounds(height);
  return clamp(height * (ratio ?? 0.5), minY, maxY);
};

const clampPortRatio = (yPx: number, height: number) => {
  const { minY, maxY } = getPortVerticalBounds(height);
  return clamp(yPx, minY, maxY) / Math.max(1, height);
};

interface BaseNodeProps {
  data: NodeData;
  selected: boolean;
  bulkConnectTarget?: boolean;
  connectHoverTarget?: boolean;
  onMouseDown: (e: React.MouseEvent) => void;
  onClick?: (e: React.MouseEvent) => void;
  onContextMenu: (e: React.MouseEvent) => void;
  onConnectStart: (e: React.MouseEvent, type: 'source' | 'target') => void;
  onPortMouseUp?: (e: React.MouseEvent, nodeId: string, type: 'source' | 'target') => void;
  onUpdatePortY?: (nodeId: string, type: 'source' | 'target', ratio: number) => void;
  onResizeStart?: (e: React.MouseEvent, direction: string) => void;
  // Touch Events
  onTouchStart?: (e: React.TouchEvent) => void;
  onTouchEnd?: (e: React.TouchEvent) => void;
  onConnectTouchStart?: (e: React.TouchEvent, type: 'source' | 'target') => void;
  children: React.ReactNode;
  scale: number;
  isDark?: boolean;
}

const BaseNode: React.FC<BaseNodeProps> = ({ 
  data, selected, bulkConnectTarget = false, connectHoverTarget = false, onMouseDown, onClick, onContextMenu, onConnectStart, onPortMouseUp, onUpdatePortY, children, onResizeStart, 
  onTouchStart, onTouchEnd, onConnectTouchStart, scale, isDark = true
}) => {
  const [leftHoverPos, setLeftHoverPos] = useState<{ x: number; y: number } | null>(null);
  const [rightHoverPos, setRightHoverPos] = useState<{ x: number; y: number } | null>(null);

  const portBg = isDark
    ? 'bg-[#18191C] border-zinc-500/80 hover:border-lime-400 hover:bg-[#222429]'
    : 'bg-white border-gray-300 hover:border-lime-500 hover:bg-lime-50';
  const portText = isDark ? 'text-zinc-300 group-hover/port:text-lime-400' : 'text-gray-600 group-hover/port:text-lime-600';
  const isGroup = data.type === NodeType.GROUP;

  // Filter touch events to exclude interactive areas
  const handleTouchStartFiltered = (e: React.TouchEvent) => {
    const target = e.target as HTMLElement;
    
    // Check if touching an interactive element or inside a contenteditable area
    const isInteractive = target.closest('[data-interactive="true"]') ||
                          target.closest('.absolute.top-full') ||
                          target.closest('.absolute.bottom-full') ||
                          target.tagName === 'INPUT' ||
                          target.tagName === 'TEXTAREA' ||
                          target.tagName === 'BUTTON' ||
                          target.closest('button') ||
                          target.closest('input') ||
                          target.closest('textarea') ||
                          target.closest('[contenteditable="true"]') ||
                          // 检查元素本身或父元素是否是contenteditable
                          (target.isContentEditable || target.closest('[contenteditable]'));
    
    // If touching interactive element, don't call parent handler
    if (isInteractive) {
      return;
    }
    
    // Otherwise, call the parent handler
    if (onTouchStart) {
      onTouchStart(e);
    }
  };

  const handleTouchEndFiltered = (e: React.TouchEvent) => {
    const target = e.target as HTMLElement;
    
    const isInteractive = target.closest('[data-interactive="true"]') ||
                          target.closest('.absolute.top-full') ||
                          target.closest('.absolute.bottom-full') ||
                          target.tagName === 'INPUT' ||
                          target.tagName === 'TEXTAREA' ||
                          target.tagName === 'BUTTON' ||
                          target.closest('button') ||
                          target.closest('input') ||
                          target.closest('textarea') ||
                          target.closest('[contenteditable="true"]') ||
                          (target.isContentEditable || target.closest('[contenteditable]'));
    
    if (isInteractive) {
      return;
    }
    
    if (onTouchEnd) {
      onTouchEnd(e);
    }
  };

  const handleClickFiltered = (e: React.MouseEvent) => {
    const target = e.target as HTMLElement;
    
    const isInteractive = target.closest('[data-interactive="true"]') ||
                          target.closest('.absolute.top-full') ||
                          target.closest('.absolute.bottom-full') ||
                          target.closest('[contenteditable="true"]') ||
                          (target.isContentEditable || target.closest('[contenteditable]'));
    
    if (isInteractive) {
      return;
    }
    
    if (onClick) {
      onClick(e);
    }
  };

  // Z-Index Logic:
  // We rely strictly on DOM order (array order) for layering Groups vs Groups vs Nodes.
  // We do NOT boost Z-index for selected Groups, as that would make them cover their own children (if children have lower/auto z-index).
  // We only boost Z-index for selected Content Nodes or Stack Open to ensure they pop over peers if needed, 
  // but since we reorder on click, even this might be redundant, but safe for Content Nodes.
  
  let zIndex: number | undefined = undefined;
  
  if (data.isStackOpen) {
      zIndex = 1000; // Highest priority
  } else if (!isGroup && selected) {
      zIndex = 100; // Boost selected content nodes slightly
  } else {
      // Default level for Groups and Unselected Nodes.
      // They will stack based on DOM order.
      // We set a base z-index to ensure they sit above the background/grid/lines if those are lower.
      zIndex = 10; 
  }

  return (
    <div 
      className={`absolute flex flex-col group select-none`}
      style={{
        left: data.x,
        top: data.y,
        width: data.width,
        height: data.height,
        zIndex, 
        overflow: 'visible',
        pointerEvents: isGroup && !selected ? 'auto' : 'auto',
        userSelect: 'none',
        WebkitUserSelect: 'none',
      }}
      onContextMenu={onContextMenu}
      onDragStart={(e) => e.preventDefault()}
    >
      {/* Selection Border - Groups handle their own selection border in GroupNode to encompass header */}
      {selected && !isGroup && (
          <div className={`absolute inset-0 pointer-events-none rounded-xl border-2 border-lime-500/70 z-40 ${data.isStackOpen ? 'opacity-0' : 'opacity-100'}`}></div> 
      )}

      {bulkConnectTarget && !selected && !isGroup && (
          <div
              className={`absolute -inset-1 pointer-events-none rounded-2xl border z-30 ${
                  isDark
                      ? 'border-lime-400/90 shadow-[0_0_0_2px_rgba(163,230,53,0.22)]'
                      : 'border-lime-500/80 shadow-[0_0_0_2px_rgba(132,204,22,0.18)]'
              }`}
          ></div>
      )}

      {connectHoverTarget && !isGroup && (
          <div
              className={`absolute -inset-[2px] pointer-events-none rounded-xl border-2 z-40 transition-all duration-150 ${
                  isDark
                      ? 'border-lime-400 shadow-[0_0_0_3px_rgba(163,230,53,0.28),0_0_28px_rgba(132,204,22,0.45)]'
                      : 'border-lime-500 shadow-[0_0_0_3px_rgba(132,204,22,0.24),0_0_24px_rgba(132,204,22,0.35)]'
              }`}
          />
      )}

      {/* Main Content Area - This is the drag handle */}
      <div 
        className={`relative w-full h-full pointer-events-auto ${bulkConnectTarget ? 'cursor-copy' : ''}`}
        data-drag-handle="true"
        onMouseDown={onMouseDown}
        onTouchStart={handleTouchStartFiltered}
        onTouchEnd={handleTouchEndFiltered}
        onClick={handleClickFiltered}
      >
          {children}

          {/* Resize Handles */}
          {/* Bottom Right - For Everyone */}
          {data.type !== NodeType.AUDIO && (
            <div
                className="absolute -right-1 -bottom-1 w-6 h-6 cursor-se-resize z-50 flex items-end justify-end p-1 opacity-0 group-hover:opacity-100 transition-opacity"
                onMouseDown={(e) => onResizeStart && onResizeStart(e, 'SE')}
            >
                <div className={`w-2 h-2 border-r-2 border-b-2 ${isDark ? (isGroup ? 'border-zinc-500' : 'border-zinc-400') : (isGroup ? 'border-gray-500' : 'border-gray-400')}`}></div>
            </div>
          )}

          {/* Group Specific Handles (Left and Right edges) */}
          {isGroup && (
              <>
                  {/* Left Edge */}
                  <div 
                      className="absolute left-0 top-0 h-full w-2 cursor-ew-resize z-50 opacity-0 hover:opacity-100 transition-opacity flex items-center justify-start -ml-1"
                      onMouseDown={(e) => onResizeStart && onResizeStart(e, 'W')}
                  >
                      <div className="w-1 h-8 bg-zinc-400/50 rounded-full"></div>
                  </div>
                  {/* Right Edge */}
                  <div 
                      className="absolute right-0 top-0 h-full w-2 cursor-ew-resize z-50 opacity-0 hover:opacity-100 transition-opacity flex items-center justify-end -mr-1"
                      onMouseDown={(e) => onResizeStart && onResizeStart(e, 'E')}
                  >
                      <div className="w-1 h-8 bg-zinc-400/50 rounded-full"></div>
                  </div>
              </>
          )}
      </div>

      {/* Externalized, Enlarged & Movable INPUT PORT (Target) */}
      {!isGroup && data.type !== NodeType.ORIGINAL_IMAGE && data.type !== NodeType.AUDIO && (() => {
        const { minY, maxY } = getPortVerticalBounds(data.height);
        const restY = getClampedPortY(data.height, data.inputPortY);
        const cx = leftHoverPos ? leftHoverPos.x : PORT_RAIL_WIDTH - PORT_OUTSIDE_OFFSET;
        const cy = leftHoverPos ? clamp(leftHoverPos.y, minY, maxY) : restY;

        return (
          <div
            className="absolute top-0 bottom-0 -left-[64px] w-[64px] z-50 pointer-events-auto"
            data-canvas-backdrop="true"
            onMouseMove={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              const safeScale = Math.max(0.1, scale);
              const localX = (e.clientX - rect.left) / safeScale;
              const localY = (e.clientY - rect.top) / safeScale;
              setLeftHoverPos({
                x: clamp(localX, PORT_RAIL_WIDTH - PORT_MAX_OFFSET_X, PORT_RAIL_WIDTH - PORT_MIN_OFFSET_X),
                y: clamp(localY, minY, maxY),
              });
            }}
            onMouseLeave={() => setLeftHoverPos(null)}
          >
            <div
              className={`group/port absolute w-9 h-9 rounded-full border-2 flex items-center justify-center cursor-crosshair shadow-lg transition-[left,top,transform,border-color,background-color] duration-100 ease-out hover:scale-110 ${
                connectHoverTarget
                  ? (isDark
                      ? 'border-lime-400 bg-lime-500/20 text-lime-300 scale-110'
                      : 'border-lime-500 bg-lime-100 text-lime-700 scale-110')
                  : portBg
              }`}
              style={{ left: cx - PORT_SIZE / 2, top: cy - PORT_SIZE / 2 }}
              onMouseDown={(e) => e.stopPropagation()}
              onMouseUp={(e) => {
                onUpdatePortY?.(data.id, 'target', clampPortRatio(cy, data.height));
                onPortMouseUp?.(e, data.id, 'target');
              }}
              onDoubleClick={(e) => {
                e.stopPropagation();
                onUpdatePortY?.(data.id, 'target', 0.5);
              }}
              title="连接输入（双击恢复居中）"
            >
              <Icons.Plus size={18} strokeWidth={2.2} className={`transition-colors ${connectHoverTarget ? (isDark ? 'text-lime-300' : 'text-lime-700') : portText}`} />
              <div className="absolute -inset-4 rounded-full bg-transparent z-10"></div>
            </div>
          </div>
        );
      })()}

      {/* Externalized, Enlarged & Movable OUTPUT PORT (Source) */}
      {!isGroup && (() => {
        const { minY, maxY } = getPortVerticalBounds(data.height);
        const restY = getClampedPortY(data.height, data.outputPortY);
        const cx = rightHoverPos ? rightHoverPos.x : PORT_OUTSIDE_OFFSET;
        const cy = rightHoverPos ? clamp(rightHoverPos.y, minY, maxY) : restY;

        return (
          <div
            className="absolute top-0 bottom-0 left-full w-[64px] z-50 pointer-events-auto"
            data-canvas-backdrop="true"
            onMouseMove={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              const safeScale = Math.max(0.1, scale);
              const localX = (e.clientX - rect.left) / safeScale;
              const localY = (e.clientY - rect.top) / safeScale;
              setRightHoverPos({
                x: clamp(localX, PORT_MIN_OFFSET_X, PORT_MAX_OFFSET_X),
                y: clamp(localY, minY, maxY),
              });
            }}
            onMouseLeave={() => setRightHoverPos(null)}
          >
            <div
              className={`group/port absolute w-9 h-9 rounded-full border-2 flex items-center justify-center cursor-crosshair shadow-lg transition-[left,top,transform,border-color,background-color] duration-100 ease-out hover:scale-110 ${portBg}`}
              style={{ left: cx - PORT_SIZE / 2, top: cy - PORT_SIZE / 2 }}
              onMouseDown={(e) => {
                onUpdatePortY?.(data.id, 'source', clampPortRatio(cy, data.height));
                onConnectStart(e, 'source');
              }}
              onTouchStart={(e) => onConnectTouchStart?.(e, 'source')}
              onDoubleClick={(e) => {
                e.stopPropagation();
                onUpdatePortY?.(data.id, 'source', 0.5);
              }}
              title="拖拽输出连线（双击恢复居中）"
            >
              <Icons.Plus size={18} strokeWidth={2.2} className={`transition-colors ${portText}`} />
              <div className="absolute -inset-4 rounded-full bg-transparent z-10"></div>
            </div>
          </div>
        );
      })()}
    </div>
  );
};

export default BaseNode;
