import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Icons } from './Icons';
import { NodeData, Connection, CanvasTransform, Point } from '../types';
import { getClampedPortY } from './Nodes/BaseNode';

const getBezierControlOffset = (sx: number, tx: number): number => {
    const dx = tx - sx;
    return dx >= 0
        ? Math.min(240, Math.max(72, dx * 0.48))
        : Math.min(260, Math.max(110, Math.abs(dx) * 0.5));
};

type ConnectionControlPoint = { connectionId: string; x: number; y: number };

interface ComputedConnection {
    conn: Connection;
    sx: number;
    sy: number;
    cp1x: number;
    cp1y: number;
    cp2x: number;
    cp2y: number;
    tx: number;
    ty: number;
    minX: number;
    minY: number;
    maxX: number;
    maxY: number;
}

interface BaseConnectionBatch {
    usePath2D: boolean;
    allPath: Path2D | null;
    allItems: ComputedConnection[];
    hasAny: boolean;
}

interface HighlightConnectionBatch {
    usePath2D: boolean;
    endpointSelectedPath: Path2D | null;
    endpointSelectedItems: ComputedConnection[];
    hasEndpointSelected: boolean;
    hoveredItem: ComputedConnection | null;
    selectedItem: ComputedConnection | null;
}

const PATH2D_CACHE_LIMIT = 800;
const CANVAS_OVERSCAN_PX = 280;
const MAX_CANVAS_DIM = 4096;

const sizeOverscanCanvas = (
    canvas: HTMLCanvasElement,
    cssWidth: number,
    cssHeight: number
) => {
    const bufferCssWidth = cssWidth + CANVAS_OVERSCAN_PX * 2;
    const bufferCssHeight = cssHeight + CANVAS_OVERSCAN_PX * 2;
    const rawDpr = Math.min(window.devicePixelRatio || 1, 2);
    const dpr = Math.min(
        rawDpr,
        MAX_CANVAS_DIM / bufferCssWidth,
        MAX_CANVAS_DIM / bufferCssHeight
    );
    const targetWidth = Math.max(1, Math.round(bufferCssWidth * dpr));
    const targetHeight = Math.max(1, Math.round(bufferCssHeight * dpr));

    if (canvas.width !== targetWidth || canvas.height !== targetHeight) {
        canvas.width = targetWidth;
        canvas.height = targetHeight;
    }

    if (canvas.style.transform !== 'translate3d(0px, 0px, 0px)') {
        canvas.style.transform = 'translate3d(0px, 0px, 0px)';
    }

    return { dpr, targetWidth, targetHeight };
};

const strokeConnectionBatch = (
    ctx: CanvasRenderingContext2D,
    usePath2D: boolean,
    path: Path2D | null,
    items: ComputedConnection[],
    viewLeft: number,
    viewTop: number,
    viewRight: number,
    viewBottom: number
) => {
    if (usePath2D && path) {
        ctx.stroke(path);
        return;
    }

    ctx.beginPath();
    let drawn = false;
    for (const item of items) {
        if (
            item.maxX < viewLeft ||
            item.minX > viewRight ||
            item.maxY < viewTop ||
            item.minY > viewBottom
        ) {
            continue;
        }
        ctx.moveTo(item.sx, item.sy);
        ctx.bezierCurveTo(item.cp1x, item.cp1y, item.cp2x, item.cp2y, item.tx, item.ty);
        drawn = true;
    }
    if (drawn) ctx.stroke();
};

const getBezierPoint = (
    p0: Point,
    p1: Point,
    p2: Point,
    p3: Point,
    t: number
): Point => {
    const mt = 1 - t;
    const mt2 = mt * mt;
    const t2 = t * t;
    return {
        x: mt2 * mt * p0.x + 3 * mt2 * t * p1.x + 3 * mt * t2 * p2.x + t2 * t * p3.x,
        y: mt2 * mt * p0.y + 3 * mt2 * t * p1.y + 3 * mt * t2 * p2.y + t2 * t * p3.y,
    };
};

const findClosestPointOnConnection = (
    item: ComputedConnection,
    target: Point
): { point: Point; distSq: number } => {
    const p0 = { x: item.sx, y: item.sy };
    const p1 = { x: item.cp1x, y: item.cp1y };
    const p2 = { x: item.cp2x, y: item.cp2y };
    const p3 = { x: item.tx, y: item.ty };

    let bestT = 0.5;
    let bestDistSq = Number.POSITIVE_INFINITY;

    const coarseSteps = 16;
    for (let i = 0; i <= coarseSteps; i++) {
        const t = i / coarseSteps;
        const point = getBezierPoint(p0, p1, p2, p3, t);
        const dx = point.x - target.x;
        const dy = point.y - target.y;
        const distSq = dx * dx + dy * dy;
        if (distSq < bestDistSq) {
            bestDistSq = distSq;
            bestT = t;
        }
    }

    const halfWindow = 1 / coarseSteps;
    const start = Math.max(0, bestT - halfWindow);
    const end = Math.min(1, bestT + halfWindow);
    const fineSteps = 8;
    let bestPoint = getBezierPoint(p0, p1, p2, p3, bestT);
    for (let i = 0; i <= fineSteps; i++) {
        const t = start + ((end - start) * i) / fineSteps;
        const point = getBezierPoint(p0, p1, p2, p3, t);
        const dx = point.x - target.x;
        const dy = point.y - target.y;
        const distSq = dx * dx + dy * dy;
        if (distSq < bestDistSq) {
            bestDistSq = distSq;
            bestPoint = point;
        }
    }

    return { point: bestPoint, distSq: bestDistSq };
};

interface ConnectionsLayerProps {
    connections: Connection[];
    nodeById: Map<string, NodeData>;
    transform: CanvasTransform;
    selectedConnectionId: string | null;
    selectedNodeIds: Set<string>;
    isDark: boolean;
    dragMode: string;
    connectionStartNodeId: string | null;
    tempConnection: Point | null;
    containerRef: React.RefObject<HTMLDivElement | null>;
    viewportSize: { width: number; height: number };
    trySelectConnectionRef?: React.MutableRefObject<((clientX: number, clientY: number) => boolean) | null>;
    onSelectConnection: (id: string) => void;
    onRemoveConnection: (id: string) => void;
}

const ConnectionsLayerComponent: React.FC<ConnectionsLayerProps> = ({
    connections,
    nodeById,
    transform,
    selectedConnectionId,
    selectedNodeIds,
    isDark,
    dragMode,
    connectionStartNodeId,
    tempConnection,
    containerRef,
    viewportSize,
    trySelectConnectionRef,
    onSelectConnection,
    onRemoveConnection,
}) => {
    const baseCanvasRef = useRef<HTMLCanvasElement | null>(null);
    const highlightCanvasRef = useRef<HTMLCanvasElement | null>(null);
    const [hoveredConnectionId, setHoveredConnectionId] = useState<string | null>(null);
    const [connectionControlPoint, setConnectionControlPoint] = useState<ConnectionControlPoint | null>(null);
    const pendingControlPointRef = useRef<ConnectionControlPoint | null>(null);
    const animationFrameRef = useRef<number | null>(null);
    const hoverRafRef = useRef<number | null>(null);
    const pendingHoverCoordsRef = useRef<{ clientX: number; clientY: number } | null>(null);
    const baseDrawnRef = useRef<{
        x: number;
        y: number;
        k: number;
        batch: BaseConnectionBatch;
        isDark: boolean;
        cssWidth: number;
        cssHeight: number;
        isEmpty: boolean;
    } | null>(null);
    const highlightDrawnRef = useRef<{
        x: number;
        y: number;
        k: number;
        batch: HighlightConnectionBatch;
        isDark: boolean;
        cssWidth: number;
        cssHeight: number;
        hasTempConnection: boolean;
        isEmpty: boolean;
    } | null>(null);

    // Cache computed bezier coordinates only when connections or endpoint node geometries change.
    const computedConnections = useMemo<ComputedConnection[]>(() => {
        const result: ComputedConnection[] = [];
        for (const conn of connections) {
            const source = nodeById.get(conn.sourceId);
            const target = nodeById.get(conn.targetId);
            if (!source || !target) continue;

            const sx = source.x + source.width;
            const sy = source.y + getClampedPortY(source.height, source.outputPortY);
            const tx = target.x;
            const ty = target.y + getClampedPortY(target.height, target.inputPortY);
            const cp = getBezierControlOffset(sx, tx);
            const cp1x = sx + cp;
            const cp1y = sy;
            const cp2x = tx - cp;
            const cp2y = ty;

            result.push({
                conn,
                sx,
                sy,
                cp1x,
                cp1y,
                cp2x,
                cp2y,
                tx,
                ty,
                minX: Math.min(sx, cp1x, cp2x, tx),
                minY: Math.min(sy, ty),
                maxX: Math.max(sx, cp1x, cp2x, tx),
                maxY: Math.max(sy, ty),
            });
        }
        return result;
    }, [connections, nodeById]);

    const isIdle = dragMode === 'NONE';
    const activeHoverId = isIdle ? hoveredConnectionId : null;

    // Static base wire batch: depends ONLY on connection geometry so node/wire selection never redraws it.
    const baseBatch = useMemo<BaseConnectionBatch>(() => {
        const usePath2D = typeof Path2D !== 'undefined' && computedConnections.length <= PATH2D_CACHE_LIMIT;
        const allPath = usePath2D ? new Path2D() : null;
        const allItems: ComputedConnection[] = [];

        for (const item of computedConnections) {
            if (allPath) {
                allPath.moveTo(item.sx, item.sy);
                allPath.bezierCurveTo(item.cp1x, item.cp1y, item.cp2x, item.cp2y, item.tx, item.ty);
            } else {
                allItems.push(item);
            }
        }

        return {
            usePath2D,
            allPath,
            allItems,
            hasAny: computedConnections.length > 0,
        };
    }, [computedConnections]);

    // Interactive highlight batch: covers endpoint-selected, hovered, and clicked-selected wires.
    const highlightBatch = useMemo<HighlightConnectionBatch>(() => {
        const usePath2D = typeof Path2D !== 'undefined' && computedConnections.length <= PATH2D_CACHE_LIMIT;
        const endpointSelectedPath = usePath2D ? new Path2D() : null;
        const endpointSelectedItems: ComputedConnection[] = [];

        let hasEndpointSelected = false;
        let hoveredItem: ComputedConnection | null = null;
        let selectedItem: ComputedConnection | null = null;

        for (const item of computedConnections) {
            const connId = item.conn.id;
            if (connId === selectedConnectionId) {
                selectedItem = item;
                continue;
            }
            if (connId === activeHoverId) {
                hoveredItem = item;
                continue;
            }

            if (selectedNodeIds.has(item.conn.sourceId) || selectedNodeIds.has(item.conn.targetId)) {
                hasEndpointSelected = true;
                if (endpointSelectedPath) {
                    endpointSelectedPath.moveTo(item.sx, item.sy);
                    endpointSelectedPath.bezierCurveTo(item.cp1x, item.cp1y, item.cp2x, item.cp2y, item.tx, item.ty);
                } else {
                    endpointSelectedItems.push(item);
                }
            }
        }

        return {
            usePath2D,
            endpointSelectedPath,
            endpointSelectedItems,
            hasEndpointSelected,
            hoveredItem,
            selectedItem,
        };
    }, [computedConnections, selectedNodeIds, selectedConnectionId, activeHoverId]);

    const computedConnectionsRef = useRef(computedConnections);
    computedConnectionsRef.current = computedConnections;

    const baseBatchRef = useRef(baseBatch);
    baseBatchRef.current = baseBatch;

    const highlightBatchRef = useRef(highlightBatch);
    highlightBatchRef.current = highlightBatch;

    const transformRef = useRef(transform);
    transformRef.current = transform;

    const viewportSizeRef = useRef(viewportSize);
    viewportSizeRef.current = viewportSize;

    const isDarkRef = useRef(isDark);
    isDarkRef.current = isDark;

    const dragModeRef = useRef(dragMode);
    dragModeRef.current = dragMode;

    const connectionStartNodeIdRef = useRef(connectionStartNodeId);
    connectionStartNodeIdRef.current = connectionStartNodeId;

    const tempConnectionRef = useRef(tempConnection);
    tempConnectionRef.current = tempConnection;

    const nodeByIdRef = useRef(nodeById);
    nodeByIdRef.current = nodeById;

    const selectedConnectionIdRef = useRef(selectedConnectionId);
    selectedConnectionIdRef.current = selectedConnectionId;

    const hoveredConnectionIdRef = useRef(hoveredConnectionId);
    hoveredConnectionIdRef.current = hoveredConnectionId;

    const onSelectConnectionRef = useRef(onSelectConnection);
    onSelectConnectionRef.current = onSelectConnection;

    const flushControlPoint = useCallback(() => {
        animationFrameRef.current = null;
        const next = pendingControlPointRef.current;
        setConnectionControlPoint(prev => {
            if (!prev && !next) return prev;
            if (
                prev &&
                next &&
                prev.connectionId === next.connectionId &&
                Math.abs(prev.x - next.x) < 0.5 &&
                Math.abs(prev.y - next.y) < 0.5
            ) {
                return prev;
            }
            return next;
        });
    }, []);

    const scheduleControlPoint = useCallback((next: ConnectionControlPoint | null) => {
        pendingControlPointRef.current = next;
        if (animationFrameRef.current !== null) return;
        animationFrameRef.current = window.requestAnimationFrame(flushControlPoint);
    }, [flushControlPoint]);

    useEffect(() => {
        return () => {
            if (animationFrameRef.current !== null) {
                window.cancelAnimationFrame(animationFrameRef.current);
            }
            if (hoverRafRef.current !== null) {
                window.cancelAnimationFrame(hoverRafRef.current);
            }
        };
    }, []);

    useEffect(() => {
        if (!selectedConnectionId) {
            scheduleControlPoint(null);
            return;
        }
        if (connectionControlPoint && connectionControlPoint.connectionId !== selectedConnectionId) {
            scheduleControlPoint(null);
        }
    }, [connectionControlPoint, scheduleControlPoint, selectedConnectionId]);

    useEffect(() => {
        if (dragMode !== 'NONE') {
            if (hoveredConnectionIdRef.current !== null) {
                setHoveredConnectionId(null);
            }
            if (containerRef.current && containerRef.current.style.cursor) {
                containerRef.current.style.cursor = '';
            }
        }
    }, [dragMode, containerRef]);

    const hitTestConnection = useCallback((
        clientX: number,
        clientY: number,
        hitRadiusScreenPx: number
    ): { conn: Connection; point: Point } | null => {
        const container = containerRef.current;
        if (!container) return null;
        const rect = container.getBoundingClientRect();
        const t = transformRef.current;
        const scale = Math.max(t.k, 0.001);
        const wx = (clientX - rect.left - t.x) / scale;
        const wy = (clientY - rect.top - t.y) / scale;
        const hitRadiusWorld = hitRadiusScreenPx / scale;
        const maxDistSq = hitRadiusWorld * hitRadiusWorld;

        const list = computedConnectionsRef.current;
        let bestMatch: { conn: Connection; point: Point } | null = null;
        let bestDistSq = maxDistSq;

        for (let i = list.length - 1; i >= 0; i--) {
            const item = list[i];
            if (
                wx < item.minX - hitRadiusWorld ||
                wx > item.maxX + hitRadiusWorld ||
                wy < item.minY - hitRadiusWorld ||
                wy > item.maxY + hitRadiusWorld
            ) {
                continue;
            }
            const { point, distSq } = findClosestPointOnConnection(item, { x: wx, y: wy });
            if (distSq <= bestDistSq) {
                bestDistSq = distSq;
                bestMatch = { conn: item.conn, point };
            }
        }

        return bestMatch;
    }, [containerRef]);

    useEffect(() => {
        if (!trySelectConnectionRef) return;
        trySelectConnectionRef.current = (clientX: number, clientY: number) => {
            const hit = hitTestConnection(clientX, clientY, 11);
            if (!hit) return false;
            const nextControlPoint = { connectionId: hit.conn.id, x: hit.point.x, y: hit.point.y };
            pendingControlPointRef.current = nextControlPoint;
            setConnectionControlPoint(nextControlPoint);
            onSelectConnectionRef.current(hit.conn.id);
            return true;
        };
        return () => {
            trySelectConnectionRef.current = null;
        };
    }, [hitTestConnection, trySelectConnectionRef]);

    useEffect(() => {
        const container = containerRef.current;
        if (!container) return;

        const clearHover = () => {
            if (hoveredConnectionIdRef.current !== null) {
                setHoveredConnectionId(null);
            }
            if (container.style.cursor) {
                container.style.cursor = '';
            }
        };

        const runHoverTest = () => {
            hoverRafRef.current = null;
            if (dragModeRef.current !== 'NONE') {
                clearHover();
                return;
            }
            const coords = pendingHoverCoordsRef.current;
            if (!coords) return;

            const hit = hitTestConnection(coords.clientX, coords.clientY, 10);
            const nextId = hit ? hit.conn.id : null;
            if (hoveredConnectionIdRef.current !== nextId) {
                setHoveredConnectionId(nextId);
            }
            const nextCursor = hit ? 'pointer' : '';
            if (container.style.cursor !== nextCursor) {
                container.style.cursor = nextCursor;
            }

            if (hit && selectedConnectionIdRef.current === hit.conn.id) {
                scheduleControlPoint({
                    connectionId: hit.conn.id,
                    x: hit.point.x,
                    y: hit.point.y,
                });
            }
        };

        const handlePointerMove = (e: PointerEvent) => {
            if (dragModeRef.current !== 'NONE') return;

            const target = e.target;
            const isBackdrop =
                target === container ||
                (target instanceof HTMLElement && target.dataset.canvasBackdrop === 'true');
            if (!isBackdrop) {
                clearHover();
                return;
            }

            pendingHoverCoordsRef.current = { clientX: e.clientX, clientY: e.clientY };
            if (hoverRafRef.current === null) {
                hoverRafRef.current = window.requestAnimationFrame(runHoverTest);
            }
        };

        const handlePointerLeave = () => {
            pendingHoverCoordsRef.current = null;
            clearHover();
        };

        container.addEventListener('pointermove', handlePointerMove, { passive: true });
        container.addEventListener('pointerleave', handlePointerLeave);
        return () => {
            container.removeEventListener('pointermove', handlePointerMove);
            container.removeEventListener('pointerleave', handlePointerLeave);
            if (container.style.cursor) {
                container.style.cursor = '';
            }
        };
    }, [containerRef, hitTestConnection, scheduleControlPoint]);

    const drawBaseLayer = useCallback(() => {
        const canvas = baseCanvasRef.current;
        if (!canvas) return;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        const vp = viewportSizeRef.current;
        const t = transformRef.current;
        const dark = isDarkRef.current;
        const base = baseBatchRef.current;

        const cssWidth = Math.max(1, Math.round(vp.width || containerRef.current?.clientWidth || window.innerWidth));
        const cssHeight = Math.max(1, Math.round(vp.height || containerRef.current?.clientHeight || window.innerHeight));

        const isEmpty = !base.hasAny;
        const drawn = baseDrawnRef.current;
        if (
            isEmpty &&
            drawn?.isEmpty &&
            drawn.cssWidth === cssWidth &&
            drawn.cssHeight === cssHeight
        ) {
            return;
        }

        const dx = t.x - (drawn?.x ?? 0);
        const dy = t.y - (drawn?.y ?? 0);
        const canReuseOverscan =
            drawn !== null &&
            drawn.k === t.k &&
            drawn.batch === base &&
            drawn.isDark === dark &&
            drawn.cssWidth === cssWidth &&
            drawn.cssHeight === cssHeight &&
            Math.abs(dx) < CANVAS_OVERSCAN_PX - 24 &&
            Math.abs(dy) < CANVAS_OVERSCAN_PX - 24;

        if (canReuseOverscan) {
            if (!drawn.isEmpty) {
                canvas.style.transform = `translate3d(${dx}px, ${dy}px, 0)`;
            }
            return;
        }

        const { dpr, targetWidth, targetHeight } = sizeOverscanCanvas(canvas, cssWidth, cssHeight);
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, targetWidth, targetHeight);

        if (!isEmpty) {
            const scale = Math.max(t.k, 0.001);
            ctx.setTransform(
                dpr * t.k,
                0,
                0,
                dpr * t.k,
                dpr * (t.x + CANVAS_OVERSCAN_PX),
                dpr * (t.y + CANVAS_OVERSCAN_PX)
            );
            ctx.lineCap = 'butt';
            ctx.lineJoin = 'round';
            ctx.setLineDash([]);
            ctx.lineDashOffset = 0;
            ctx.strokeStyle = dark ? '#52525b' : '#a1a1aa';
            ctx.lineWidth = 1.8;

            const pad = (CANVAS_OVERSCAN_PX + 40) / scale;
            strokeConnectionBatch(
                ctx,
                base.usePath2D,
                base.allPath,
                base.allItems,
                -t.x / scale - pad,
                -t.y / scale - pad,
                (cssWidth - t.x) / scale + pad,
                (cssHeight - t.y) / scale + pad
            );
        }

        baseDrawnRef.current = {
            x: t.x,
            y: t.y,
            k: t.k,
            batch: base,
            isDark: dark,
            cssWidth,
            cssHeight,
            isEmpty,
        };
    }, [containerRef]);

    const drawHighlightLayer = useCallback(() => {
        const canvas = highlightCanvasRef.current;
        if (!canvas) return;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        const vp = viewportSizeRef.current;
        const t = transformRef.current;
        const dark = isDarkRef.current;
        const hl = highlightBatchRef.current;
        const currentDragMode = dragModeRef.current;
        const hasTempConnection = !!(
            currentDragMode === 'CONNECT' &&
            connectionStartNodeIdRef.current &&
            tempConnectionRef.current
        );
        const isEmpty = !hl.hasEndpointSelected && !hl.hoveredItem && !hl.selectedItem && !hasTempConnection;

        const cssWidth = Math.max(1, Math.round(vp.width || containerRef.current?.clientWidth || window.innerWidth));
        const cssHeight = Math.max(1, Math.round(vp.height || containerRef.current?.clientHeight || window.innerHeight));

        const drawn = highlightDrawnRef.current;
        if (
            isEmpty &&
            drawn?.isEmpty &&
            drawn.cssWidth === cssWidth &&
            drawn.cssHeight === cssHeight
        ) {
            return;
        }

        const dx = t.x - (drawn?.x ?? 0);
        const dy = t.y - (drawn?.y ?? 0);
        const canReuseOverscan =
            !isEmpty &&
            drawn !== null &&
            !drawn.isEmpty &&
            drawn.k === t.k &&
            drawn.batch === hl &&
            drawn.isDark === dark &&
            drawn.cssWidth === cssWidth &&
            drawn.cssHeight === cssHeight &&
            !drawn.hasTempConnection &&
            !hasTempConnection &&
            Math.abs(dx) < CANVAS_OVERSCAN_PX - 24 &&
            Math.abs(dy) < CANVAS_OVERSCAN_PX - 24;

        if (canReuseOverscan) {
            canvas.style.transform = `translate3d(${dx}px, ${dy}px, 0)`;
            return;
        }

        const { dpr, targetWidth, targetHeight } = sizeOverscanCanvas(canvas, cssWidth, cssHeight);
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, targetWidth, targetHeight);

        if (!isEmpty) {
            const scale = Math.max(t.k, 0.001);
            ctx.setTransform(
                dpr * t.k,
                0,
                0,
                dpr * t.k,
                dpr * (t.x + CANVAS_OVERSCAN_PX),
                dpr * (t.y + CANVAS_OVERSCAN_PX)
            );
            ctx.lineJoin = 'round';
            ctx.setLineDash([]);
            ctx.lineDashOffset = 0;

            const pad = (CANVAS_OVERSCAN_PX + 40) / scale;
            const viewLeft = -t.x / scale - pad;
            const viewTop = -t.y / scale - pad;
            const viewRight = (cssWidth - t.x) / scale + pad;
            const viewBottom = (cssHeight - t.y) / scale + pad;

            // 1. Endpoint-selected connections (lineWidth > 1.8 base stroke cleanly covers grey wire underneath)
            if (hl.hasEndpointSelected) {
                ctx.lineCap = 'butt';
                ctx.lineWidth = 2.2;
                ctx.strokeStyle = dark ? '#9be02c' : '#5a960e';
                strokeConnectionBatch(
                    ctx,
                    hl.usePath2D,
                    hl.endpointSelectedPath,
                    hl.endpointSelectedItems,
                    viewLeft,
                    viewTop,
                    viewRight,
                    viewBottom
                );
            }

            // 2. Single-layer hovered connection (only when idle)
            if (hl.hoveredItem) {
                const item = hl.hoveredItem;
                ctx.lineCap = 'round';
                ctx.strokeStyle = dark ? '#a3e635' : '#65a30d';
                ctx.lineWidth = 2.2;
                ctx.beginPath();
                ctx.moveTo(item.sx, item.sy);
                ctx.bezierCurveTo(item.cp1x, item.cp1y, item.cp2x, item.cp2y, item.tx, item.ty);
                ctx.stroke();
            }

            // 3. Clicked selected connection
            if (hl.selectedItem) {
                const item = hl.selectedItem;
                ctx.lineCap = 'round';
                ctx.lineWidth = 2.7;
                ctx.strokeStyle = dark ? '#b0ee42' : '#436b10';
                ctx.beginPath();
                ctx.moveTo(item.sx, item.sy);
                ctx.bezierCurveTo(item.cp1x, item.cp1y, item.cp2x, item.cp2y, item.tx, item.ty);
                ctx.stroke();
            }

            // 4. Temp connection during drag-to-connect
            const startId = connectionStartNodeIdRef.current;
            const tempEnd = tempConnectionRef.current;
            if (hasTempConnection && startId && tempEnd) {
                const startNode = nodeByIdRef.current.get(startId);
                if (startNode) {
                    const sx = startNode.x + startNode.width;
                    const sy = startNode.y + getClampedPortY(startNode.height, startNode.outputPortY);
                    const tx = tempEnd.x;
                    const ty = tempEnd.y;
                    const cp = getBezierControlOffset(sx, tx);

                    ctx.lineCap = 'round';
                    ctx.strokeStyle = dark ? '#a3e635' : '#65a30d';
                    ctx.lineWidth = 2;
                    ctx.lineDashOffset = 0;
                    ctx.setLineDash([6, 5]);
                    ctx.beginPath();
                    ctx.moveTo(sx, sy);
                    ctx.bezierCurveTo(sx + cp, sy, tx - cp, ty, tx, ty);
                    ctx.stroke();
                    ctx.setLineDash([]);
                    ctx.lineDashOffset = 0;
                }
            }
        }

        highlightDrawnRef.current = {
            x: t.x,
            y: t.y,
            k: t.k,
            batch: hl,
            isDark: dark,
            cssWidth,
            cssHeight,
            hasTempConnection,
            isEmpty,
        };
    }, [containerRef]);

    // Synchronously repaint/translate both layers so wires stay locked 1:1 with nodes without any rAF loop.
    useLayoutEffect(() => {
        drawBaseLayer();
        drawHighlightLayer();
    }, [
        drawBaseLayer,
        drawHighlightLayer,
        baseBatch,
        highlightBatch,
        transform,
        viewportSize,
        isDark,
        dragMode,
        connectionStartNodeId,
        tempConnection,
        nodeById,
    ]);

    const selectedComputed = useMemo(
        () => (selectedConnectionId ? computedConnections.find(item => item.conn.id === selectedConnectionId) || null : null),
        [computedConnections, selectedConnectionId]
    );

    const activeControlPoint = useMemo(() => {
        if (!selectedComputed) return null;
        if (connectionControlPoint && connectionControlPoint.connectionId === selectedComputed.conn.id) {
            return connectionControlPoint;
        }
        return {
            connectionId: selectedComputed.conn.id,
            x: (selectedComputed.sx + selectedComputed.tx) / 2,
            y: (selectedComputed.sy + selectedComputed.ty) / 2,
        };
    }, [connectionControlPoint, selectedComputed]);

    const shouldBreath = (highlightBatch.hasEndpointSelected || !!highlightBatch.selectedItem) && dragMode !== 'CONNECT';
    const overscanStyle: React.CSSProperties = {
        left: -CANVAS_OVERSCAN_PX,
        top: -CANVAS_OVERSCAN_PX,
        width: viewportSize.width > 0
            ? viewportSize.width + CANVAS_OVERSCAN_PX * 2
            : `calc(100% + ${CANVAS_OVERSCAN_PX * 2}px)`,
        height: viewportSize.height > 0
            ? viewportSize.height + CANVAS_OVERSCAN_PX * 2
            : `calc(100% + ${CANVAS_OVERSCAN_PX * 2}px)`,
    };

    return (
        <>
            <canvas
                ref={baseCanvasRef}
                className="absolute pointer-events-none z-0"
                style={overscanStyle}
            />
            <canvas
                ref={highlightCanvasRef}
                className={`absolute pointer-events-none z-0 ${shouldBreath ? (isDark ? 'connection-breath-dark' : 'connection-breath-light') : ''}`}
                style={overscanStyle}
            />
            {selectedComputed && activeControlPoint && (
                <button
                    type="button"
                    style={{
                        left: transform.x + activeControlPoint.x * transform.k,
                        top: transform.y + activeControlPoint.y * transform.k,
                        transform: 'translate(-50%, -50%)',
                    }}
                    className={`absolute z-[60] w-8 h-8 flex items-center justify-center border rounded-full transition-colors shadow-md focus:outline-none ${
                        isDark
                            ? 'bg-[#1A1D21] border-zinc-600 text-zinc-400 hover:text-red-500 hover:border-red-500'
                            : 'bg-white border-gray-300 text-gray-400 hover:text-red-600 hover:border-red-600'
                    }`}
                    onMouseDown={(e) => { e.stopPropagation(); }}
                    onPointerDown={(e) => { e.stopPropagation(); }}
                    onTouchStart={(e) => { e.stopPropagation(); }}
                    onClick={(e) => {
                        e.stopPropagation();
                        e.preventDefault();
                        onRemoveConnection(selectedComputed.conn.id);
                    }}
                    onTouchEnd={(e) => {
                        e.stopPropagation();
                        e.preventDefault();
                        onRemoveConnection(selectedComputed.conn.id);
                    }}
                    title="Disconnect"
                >
                    <Icons.Scissors size={17} />
                </button>
            )}
        </>
    );
};

// Every path here is derived purely from its two endpoint nodes' x/y/width/height, so that
// geometry — not the `nodeById` map identity — is what decides whether this layer must redraw.
const sameNodeGeometry = (a?: NodeData, b?: NodeData): boolean => {
    if (a === b) return true;
    if (!a || !b) return false;
    return a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height &&
        (a.inputPortY ?? 0.5) === (b.inputPortY ?? 0.5) &&
        (a.outputPortY ?? 0.5) === (b.outputPortY ?? 0.5);
};

export const ConnectionsLayer = React.memo(ConnectionsLayerComponent, (prev, next) => {
    if (prev.connections !== next.connections) return false;
    if (prev.transform !== next.transform) return false;
    if (prev.selectedConnectionId !== next.selectedConnectionId) return false;
    if (prev.isDark !== next.isDark) return false;
    if (prev.dragMode !== next.dragMode) return false;
    if (prev.connectionStartNodeId !== next.connectionStartNodeId) return false;
    if (prev.tempConnection !== next.tempConnection) return false;
    if (prev.viewportSize !== next.viewportSize) return false;
    if (prev.containerRef !== next.containerRef) return false;
    if (prev.trySelectConnectionRef !== next.trySelectConnectionRef) return false;
    if (prev.onSelectConnection !== next.onSelectConnection) return false;
    if (prev.onRemoveConnection !== next.onRemoveConnection) return false;

    if (prev.selectedNodeIds !== next.selectedNodeIds) {
        for (const conn of next.connections) {
            if (prev.selectedNodeIds.has(conn.sourceId) !== next.selectedNodeIds.has(conn.sourceId)) return false;
            if (prev.selectedNodeIds.has(conn.targetId) !== next.selectedNodeIds.has(conn.targetId)) return false;
        }
    }

    if (prev.nodeById === next.nodeById) return true;
    for (const conn of next.connections) {
        if (!sameNodeGeometry(prev.nodeById.get(conn.sourceId), next.nodeById.get(conn.sourceId))) return false;
        if (!sameNodeGeometry(prev.nodeById.get(conn.targetId), next.nodeById.get(conn.targetId))) return false;
    }
    return true;
});
