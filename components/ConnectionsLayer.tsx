import React, { useCallback, useEffect, useRef, useState } from 'react';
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

const getClosestBezierPoint = (
    p0: Point,
    p1: Point,
    p2: Point,
    p3: Point,
    target: Point
): Point => {
    let bestT = 0.5;
    let bestDistance = Number.POSITIVE_INFINITY;

    for (let i = 0; i <= 24; i++) {
        const t = i / 24;
        const point = getBezierPoint(p0, p1, p2, p3, t);
        const dx = point.x - target.x;
        const dy = point.y - target.y;
        const distance = dx * dx + dy * dy;
        if (distance < bestDistance) {
            bestDistance = distance;
            bestT = t;
        }
    }

    const step = 1 / 24;
    const start = Math.max(0, bestT - step);
    const end = Math.min(1, bestT + step);
    for (let i = 0; i <= 8; i++) {
        const t = start + ((end - start) * i) / 8;
        const point = getBezierPoint(p0, p1, p2, p3, t);
        const dx = point.x - target.x;
        const dy = point.y - target.y;
        const distance = dx * dx + dy * dy;
        if (distance < bestDistance) {
            bestDistance = distance;
            bestT = t;
        }
    }

    return getBezierPoint(p0, p1, p2, p3, bestT);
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
    onSelectConnection: (id: string) => void;
    onRemoveConnection: (id: string) => void;
}

const ConnectionsLayerComponent: React.FC<ConnectionsLayerProps> = ({
    connections, nodeById, transform, selectedConnectionId, selectedNodeIds, isDark,
    dragMode, connectionStartNodeId, tempConnection,
    onSelectConnection, onRemoveConnection,
}) => {
    const [connectionControlPoint, setConnectionControlPoint] = useState<ConnectionControlPoint | null>(null);
    const pendingControlPointRef = useRef<ConnectionControlPoint | null>(null);
    const animationFrameRef = useRef<number | null>(null);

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

    const resolveConnectionControlPoint = useCallback((connId: string, clientX: number, clientY: number): ConnectionControlPoint | null => {
        const conn = connections.find(item => item.id === connId);
        if (!conn) return null;
        const source = nodeById.get(conn.sourceId);
        const target = nodeById.get(conn.targetId);
        if (!source || !target) return null;

        const worldPointer = {
            x: (clientX - transform.x) / transform.k,
            y: (clientY - transform.y) / transform.k,
        };

        const sx = source.x + source.width;
        const sy = source.y + getClampedPortY(source.height, source.outputPortY);
        const tx = target.x;
        const ty = target.y + getClampedPortY(target.height, target.inputPortY);
        const cp = getBezierControlOffset(sx, tx);
        const point = getClosestBezierPoint(
            { x: sx, y: sy },
            { x: sx + cp, y: sy },
            { x: tx - cp, y: ty },
            { x: tx, y: ty },
            worldPointer
        );

        return { connectionId: connId, x: point.x, y: point.y };
    }, [connections, nodeById, transform.k, transform.x, transform.y]);

    const updateConnectionControlPoint = useCallback((connId: string, clientX: number, clientY: number) => {
        if (selectedConnectionId !== connId) return;
        const next = resolveConnectionControlPoint(connId, clientX, clientY);
        if (!next) return;
        scheduleControlPoint(next);
    }, [resolveConnectionControlPoint, scheduleControlPoint, selectedConnectionId]);

    const selectConnectionAtPointer = useCallback((connId: string, clientX: number, clientY: number) => {
        const next = resolveConnectionControlPoint(connId, clientX, clientY);
        if (next) {
            pendingControlPointRef.current = next;
            setConnectionControlPoint(next);
        }
        onSelectConnection(connId);
    }, [onSelectConnection, resolveConnectionControlPoint]);

    const renderedConnections = connections.map((conn, index) => {
        const source = nodeById.get(conn.sourceId);
        const target = nodeById.get(conn.targetId);
        if (!source || !target) return null;
        const sx = source.x + source.width;
        const sy = source.y + getClampedPortY(source.height, source.outputPortY);
        const tx = target.x;
        const ty = target.y + getClampedPortY(target.height, target.inputPortY);
        const cp = getBezierControlOffset(sx, tx);
        const d = `M ${sx} ${sy} C ${sx + cp} ${sy}, ${tx - cp} ${ty}, ${tx} ${ty}`;
        const isSelected = selectedConnectionId === conn.id;
        const isEndpointSelected = selectedNodeIds.has(conn.sourceId) || selectedNodeIds.has(conn.targetId);
        const hasGradient = isEndpointSelected && !isSelected && Math.hypot(tx - sx, ty - sy) >= 1;
        const gradId = `conn-grad-${index}-${conn.id.replace(/[^a-zA-Z0-9_-]/g, '')}`;
        return { conn, sx, sy, tx, ty, d, isSelected, isEndpointSelected, hasGradient, gradId };
    }).filter((item): item is NonNullable<typeof item> => item !== null);

    return (
        <svg className="absolute inset-0 w-full h-full pointer-events-none overflow-visible z-0">
            <g transform={`translate(${transform.x},${transform.y}) scale(${transform.k})`}>
                <defs>
                    {renderedConnections.map((item) => {
                        if (!item.hasGradient) return null;
                        return (
                            <linearGradient
                                key={item.gradId}
                                id={item.gradId}
                                gradientUnits="userSpaceOnUse"
                                x1={item.sx}
                                y1={item.sy}
                                x2={item.tx}
                                y2={item.ty}
                            >
                                {isDark ? (
                                    <>
                                        <stop offset="0%" stopColor="#bef264" />
                                        <stop offset="55%" stopColor="#84cc16" />
                                        <stop offset="100%" stopColor="#65a30d" />
                                    </>
                                ) : (
                                    <>
                                        <stop offset="0%" stopColor="#84cc16" />
                                        <stop offset="55%" stopColor="#65a30d" />
                                        <stop offset="100%" stopColor="#4d7c0f" />
                                    </>
                                )}
                            </linearGradient>
                        );
                    })}
                </defs>
                {renderedConnections.map(({ conn, sx, sy, tx, ty, d, isSelected, isEndpointSelected, hasGradient, gradId }) => {
                    const isTrackingControl = connectionControlPoint?.connectionId === conn.id;
                    const showConnectionControl = isSelected;
                    const controlPoint = isTrackingControl
                        ? connectionControlPoint
                        : { x: (sx + tx) / 2, y: (sy + ty) / 2 };
                    return (
                        <g
                            key={conn.id}
                            className="pointer-events-auto cursor-pointer group"
                        >
                            {isSelected && (
                                <path
                                    d={d}
                                    stroke={isDark ? 'rgba(190,242,100,0.34)' : 'rgba(132,204,22,0.28)'}
                                    strokeWidth={6}
                                    strokeLinecap="round"
                                    fill="none"
                                    pointerEvents="none"
                                />
                            )}
                            {!isSelected && isEndpointSelected && (
                                <path
                                    d={d}
                                    stroke={isDark ? 'rgba(163,230,53,0.22)' : 'rgba(132,204,22,0.18)'}
                                    strokeWidth={5}
                                    strokeLinecap="round"
                                    fill="none"
                                    pointerEvents="none"
                                />
                            )}
                            <path
                                d={d}
                                stroke={
                                    isSelected
                                        ? (isDark ? '#bef264' : '#4d7c0f')
                                        : hasGradient
                                        ? `url(#${gradId})`
                                        : isEndpointSelected
                                        ? (isDark ? '#84cc16' : '#65a30d')
                                        : (isDark ? '#52525b' : '#a1a1aa')
                                }
                                strokeWidth={isSelected ? 2.4 : isEndpointSelected ? 2 : 1.8}
                                strokeLinecap="round"
                                fill="none"
                                pointerEvents="none"
                                className="transition-colors duration-200 group-hover:stroke-lime-400"
                            />
                            <path
                                d={d}
                                stroke="transparent"
                                strokeWidth={20}
                                fill="none"
                                pointerEvents="stroke"
                                className="pointer-events-auto"
                                onMouseDown={(e) => {
                                    e.stopPropagation();
                                    e.preventDefault();
                                    selectConnectionAtPointer(conn.id, e.clientX, e.clientY);
                                }}
                                onTouchStart={(e) => {
                                    const touch = e.touches[0];
                                    if (!touch) return;
                                    e.stopPropagation();
                                    e.preventDefault();
                                    selectConnectionAtPointer(conn.id, touch.clientX, touch.clientY);
                                }}
                                onPointerMove={(e) => updateConnectionControlPoint(conn.id, e.clientX, e.clientY)}
                                onPointerEnter={(e) => updateConnectionControlPoint(conn.id, e.clientX, e.clientY)}
                            />
                            <foreignObject
                                x={controlPoint.x - 16}
                                y={controlPoint.y - 16}
                                width={32}
                                height={32}
                                className={`overflow-visible transition-opacity duration-150 ${showConnectionControl ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'}`}
                            >
                                <button
                                    className={`w-8 h-8 flex items-center justify-center border rounded-full transition-all shadow-md focus:outline-none ${isDark ? 'bg-[#1A1D21] border-zinc-600 text-zinc-400 hover:text-red-500 hover:border-red-500' : 'bg-white border-gray-300 text-gray-400 hover:text-red-600 hover:border-red-600'}`}
                                    onMouseDown={(e) => { e.stopPropagation(); }}
                                    onPointerDown={(e) => { e.stopPropagation(); }}
                                    onTouchStart={(e) => { e.stopPropagation(); }}
                                    onPointerMove={(e) => updateConnectionControlPoint(conn.id, e.clientX, e.clientY)}
                                    onPointerEnter={(e) => updateConnectionControlPoint(conn.id, e.clientX, e.clientY)}
                                    onClick={(e) => { e.stopPropagation(); e.preventDefault(); onRemoveConnection(conn.id); }}
                                    onTouchEnd={(e) => { e.stopPropagation(); e.preventDefault(); onRemoveConnection(conn.id); }}
                                    title="Disconnect"
                                >
                                    <Icons.Scissors size={17} />
                                </button>
                            </foreignObject>
                        </g>
                    );
                })}
                {dragMode === 'CONNECT' && connectionStartNodeId && tempConnection && (() => {
                    const startNode = nodeById.get(connectionStartNodeId);
                    if (!startNode) return null;
                    const sx = startNode.x + startNode.width;
                    const sy = startNode.y + getClampedPortY(startNode.height, startNode.outputPortY);
                    const tx = tempConnection.x;
                    const ty = tempConnection.y;
                    const cp = getBezierControlOffset(sx, tx);
                    return (
                        <path
                            d={`M ${sx} ${sy} C ${sx + cp} ${sy}, ${tx - cp} ${ty}, ${tx} ${ty}`}
                            stroke={isDark ? '#a3e635' : '#65a30d'}
                            strokeWidth={2}
                            strokeDasharray="6,5"
                            strokeLinecap="round"
                            fill="none"
                        />
                    );
                })()}
            </g>
        </svg>
    );
};

// Every path here is derived purely from its two endpoint nodes' x/y/width/height, so that
// geometry — not the `nodeById` map identity — is what decides whether this layer must redraw.
// `nodeById` is rebuilt into a new Map on *every* nodes-array change, including metadata-only
// edits (model/prompt/title) that move nothing, and the `connections` array alone is not a
// usable signal either: in FULL render mode it is the raw state array, whose reference does not
// change when a node moves. Comparing endpoint geometry keeps lines glued to nodes during a
// drag while still skipping the full bezier recompute for edits that change no position.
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
