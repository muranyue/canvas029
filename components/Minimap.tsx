import React, { useMemo, useRef, useEffect } from 'react';
import { NodeData, NodeType, CanvasTransform } from '../types';

interface MinimapProps {
    nodes: NodeData[];
    transform: CanvasTransform;
    viewportSize: { width: number; height: number };
    isDark: boolean;
    className?: string;
    onNavigate: (x: number, y: number) => void;
}

const MAP_WIDTH = 240;
const MAP_HEIGHT = 160;
const FRAME_RATIO = 2 / 5;
const WORLD_GRID_STEP = 260;

const MinimapComponent: React.FC<MinimapProps> = ({
    nodes,
    transform,
    viewportSize,
    isDark,
    className = '',
    onNavigate,
}) => {
    const containerRef = useRef<HTMLDivElement>(null);

    const vpW = Math.max(1, viewportSize.width);
    const vpH = Math.max(1, viewportSize.height);

    // Fixed center highlight frame: capped at 2/5 of the minimap size while preserving viewport aspect ratio
    const fitScale = Math.min(
        (MAP_WIDTH * FRAME_RATIO) / vpW,
        (MAP_HEIGHT * FRAME_RATIO) / vpH,
    );
    const frameW = vpW * fitScale;
    const frameH = vpH * fitScale;
    const frameLeft = (MAP_WIDTH - frameW) / 2;
    const frameTop = (MAP_HEIGHT - frameH) / 2;

    // World units -> minimap pixels (scales & pans dynamically with canvas transform)
    const miniScale = fitScale * transform.k;
    const mapOffsetX = MAP_WIDTH / 2 + (transform.x - vpW / 2) * fitScale;
    const mapOffsetY = MAP_HEIGHT / 2 + (transform.y - vpH / 2) * fitScale;

    const gridStyle = useMemo(() => {
        let step = WORLD_GRID_STEP * miniScale;
        if (!Number.isFinite(step) || step <= 0) step = 16;
        while (step < 5) step *= 2;

        const dotColor = isDark ? 'rgba(255, 255, 255, 0.14)' : 'rgba(15, 23, 42, 0.14)';
        return {
            backgroundImage: `radial-gradient(circle, ${dotColor} 1px, transparent 1px)`,
            backgroundSize: `${step}px ${step}px`,
            backgroundPosition: `${mapOffsetX}px ${mapOffsetY}px`,
        };
    }, [miniScale, mapOffsetX, mapOffsetY, isDark]);

    const miniNodes = useMemo(() => {
        const groups: Array<{ id: string; mx: number; my: number; mw: number; mh: number }> = [];
        const items: Array<{ id: string; mx: number; my: number; mw: number; mh: number }> = [];

        for (const node of nodes) {
            const mx = node.x * miniScale + mapOffsetX;
            const my = node.y * miniScale + mapOffsetY;
            const mw = Math.max(2, node.width * miniScale);
            const mh = Math.max(2, node.height * miniScale);

            if (mx + mw < 0 || mx > MAP_WIDTH || my + mh < 0 || my > MAP_HEIGHT) continue;

            const entry = { id: node.id, mx, my, mw, mh };
            if (node.type === NodeType.GROUP) {
                groups.push(entry);
            } else {
                items.push(entry);
            }
        }

        return { groups, items };
    }, [nodes, miniScale, mapOffsetX, mapOffsetY]);

    // Drag & Click-to-Center Navigation
    const latestRef = useRef({ fitScale, transform, onNavigate });
    latestRef.current = { fitScale, transform, onNavigate };

    const dragRef = useRef<{
        startX: number;
        startY: number;
        startTx: number;
        startTy: number;
        rectLeft: number;
        rectTop: number;
        moved: boolean;
    } | null>(null);

    const listenersRef = useRef<{
        moveMouse: (e: MouseEvent) => void;
        upMouse: (e: MouseEvent) => void;
        moveTouch: (e: TouchEvent) => void;
        upTouch: (e: TouchEvent) => void;
    } | null>(null);

    const cleanupListeners = () => {
        if (!listenersRef.current) return;
        document.removeEventListener('mousemove', listenersRef.current.moveMouse);
        document.removeEventListener('mouseup', listenersRef.current.upMouse);
        document.removeEventListener('touchmove', listenersRef.current.moveTouch);
        document.removeEventListener('touchend', listenersRef.current.upTouch);
        listenersRef.current = null;
    };

    const handlePointerMove = (clientX: number, clientY: number) => {
        const drag = dragRef.current;
        if (!drag) return;

        const dx = clientX - drag.startX;
        const dy = clientY - drag.startY;
        if (!drag.moved && Math.hypot(dx, dy) >= 4) {
            drag.moved = true;
        }

        const { fitScale: curFitScale, onNavigate: navigate } = latestRef.current;
        navigate(drag.startTx + dx / curFitScale, drag.startTy + dy / curFitScale);
    };

    const handlePointerEnd = (clientX: number, clientY: number) => {
        const drag = dragRef.current;
        dragRef.current = null;
        cleanupListeners();
        if (!drag || drag.moved) return;

        const { fitScale: curFitScale, onNavigate: navigate } = latestRef.current;
        const clickX = clientX - drag.rectLeft;
        const clickY = clientY - drag.rectTop;
        const offsetX = clickX - MAP_WIDTH / 2;
        const offsetY = clickY - MAP_HEIGHT / 2;
        navigate(drag.startTx - offsetX / curFitScale, drag.startTy - offsetY / curFitScale);
    };

    const startDragSession = (clientX: number, clientY: number, isTouch: boolean) => {
        const rect = containerRef.current?.getBoundingClientRect();
        const { transform: curTransform } = latestRef.current;

        dragRef.current = {
            startX: clientX,
            startY: clientY,
            startTx: curTransform.x,
            startTy: curTransform.y,
            rectLeft: rect?.left ?? 0,
            rectTop: rect?.top ?? 0,
            moved: false,
        };

        cleanupListeners();

        const moveMouse = (ev: MouseEvent) => handlePointerMove(ev.clientX, ev.clientY);
        const upMouse = (ev: MouseEvent) => handlePointerEnd(ev.clientX, ev.clientY);
        const moveTouch = (ev: TouchEvent) => {
            ev.preventDefault();
            const touch = ev.touches[0];
            if (touch) handlePointerMove(touch.clientX, touch.clientY);
        };
        const upTouch = (ev: TouchEvent) => {
            const touch = ev.changedTouches[0];
            handlePointerEnd(touch?.clientX ?? clientX, touch?.clientY ?? clientY);
        };

        listenersRef.current = { moveMouse, upMouse, moveTouch, upTouch };

        if (isTouch) {
            document.addEventListener('touchmove', moveTouch, { passive: false });
            document.addEventListener('touchend', upTouch);
        } else {
            document.addEventListener('mousemove', moveMouse);
            document.addEventListener('mouseup', upMouse);
        }
    };

    useEffect(() => {
        return () => {
            dragRef.current = null;
            cleanupListeners();
        };
    }, []);

    const bgClass = isDark ? 'bg-[#121316] border-zinc-700/80' : 'bg-white border-gray-200';
    const nodeClass = isDark ? 'bg-zinc-400/70' : 'bg-gray-400/80';
    const groupClass = isDark
        ? 'border border-zinc-500/50 bg-zinc-700/20'
        : 'border border-gray-400/50 bg-gray-200/40';
    const viewportBorder = isDark ? 'border-lime-400/90' : 'border-lime-600/90';

    return (
        <div
            ref={containerRef}
            className={`relative rounded-lg overflow-hidden border shadow-xl backdrop-blur-sm cursor-grab active:cursor-grabbing select-none ${bgClass} ${className}`}
            style={{ width: MAP_WIDTH, height: MAP_HEIGHT }}
            onMouseDown={(e) => {
                e.stopPropagation();
                e.preventDefault();
                startDragSession(e.clientX, e.clientY, false);
            }}
            onTouchStart={(e) => {
                e.stopPropagation();
                e.preventDefault();
                const touch = e.touches[0];
                if (touch) startDragSession(touch.clientX, touch.clientY, true);
            }}
            onWheel={(e) => e.stopPropagation()}
            data-interactive="true"
        >
            {/* Dynamic Scaling & Panning Background Grid */}
            <div className="absolute inset-0 pointer-events-none" style={gridStyle} />

            {/* Group Containers */}
            {miniNodes.groups.map((group) => (
                <div
                    key={group.id}
                    className={`absolute rounded-[2px] pointer-events-none ${groupClass}`}
                    style={{
                        left: group.mx,
                        top: group.my,
                        width: group.mw,
                        height: group.mh,
                    }}
                />
            ))}

            {/* Content Nodes */}
            {miniNodes.items.map((node) => (
                <div
                    key={node.id}
                    className={`absolute rounded-[2px] pointer-events-none z-[1] ${nodeClass}`}
                    style={{
                        left: node.mx,
                        top: node.my,
                        width: node.mw,
                        height: node.mh,
                    }}
                />
            ))}

            {/* Fixed Center Highlight Frame (2/5 of Minimap) */}
            <div
                className={`absolute border-[1.5px] rounded-[3px] z-10 pointer-events-none ${viewportBorder}`}
                style={{
                    left: frameLeft,
                    top: frameTop,
                    width: frameW,
                    height: frameH,
                    boxShadow: isDark
                        ? '0 0 0 9999px rgba(0, 0, 0, 0.42)'
                        : '0 0 0 9999px rgba(15, 23, 42, 0.14)',
                }}
            />
        </div>
    );
};

// The full `nodes` array gets a new reference on every canvas edit, including
// metadata-only changes that don't move or resize anything. Comparing only
// geometry fields skips unnecessary minimap re-renders.
const nodesGeometryEqual = (a: NodeData[], b: NodeData[]): boolean => {
    if (a === b) return true;
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
        const na = a[i];
        const nb = b[i];
        if (na === nb) continue;
        if (
            na.id !== nb.id ||
            na.type !== nb.type ||
            na.x !== nb.x ||
            na.y !== nb.y ||
            na.width !== nb.width ||
            na.height !== nb.height
        ) {
            return false;
        }
    }
    return true;
};

export const Minimap = React.memo(MinimapComponent, (prev, next) => {
    if (prev.transform !== next.transform) return false;
    if (prev.viewportSize.width !== next.viewportSize.width || prev.viewportSize.height !== next.viewportSize.height) return false;
    if (prev.isDark !== next.isDark) return false;
    if (prev.className !== next.className) return false;
    if (prev.onNavigate !== next.onNavigate) return false;
    return nodesGeometryEqual(prev.nodes, next.nodes);
});
