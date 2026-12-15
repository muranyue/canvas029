import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { NodeData, Connection, CanvasTransform, Point, DragMode, ProjectMeta } from '../types';
import {
    PersistedCanvasSnapshot,
    NodeMedia,
    isInlineMediaUrl,
    isSameMediaMap,
    buildMediaMap,
    normalizeNodesForLoad,
    loadState,
    loadProjectSnapshot,
    saveProjectSnapshot,
    syncProjectMetaFromSnapshot,
} from '../services/projectStorage';

// Keep at least one off-screen node range preloaded, regardless of zoom level.
const VIEWPORT_CULL_BUFFER_PX = 240;
const MIN_PRELOAD_NODE_BUFFER_WORLD = 900;
const SPATIAL_HASH_CELL_SIZE = 1200;
const MAX_INDEXED_CELLS_PER_NODE = 128;
const MAX_INDEXED_CELLS_PER_CONNECTION = 128;

interface SpatialBounds {
    left: number;
    top: number;
    right: number;
    bottom: number;
}

interface NodeSpatialIndexData {
    cellMap: Map<string, string[]>;
    boundsById: Map<string, SpatialBounds & { node: NodeData }>;
    overflowIds: string[];
    geometryById: Map<string, SpatialBounds>;
}

interface ConnectionSpatialIndexData {
    cellMap: Map<string, string[]>;
    boundsById: Map<string, SpatialBounds & { conn: Connection }>;
    overflowIds: string[];
    geometryById: Map<string, SpatialBounds>;
}

const toCellKey = (x: number, y: number) => `${x},${y}`;
const matchesNodeBounds = (bounds: SpatialBounds | undefined, node: NodeData) =>
    !!bounds &&
    bounds.left === node.x &&
    bounds.top === node.y &&
    bounds.right === node.x + node.width &&
    bounds.bottom === node.y + node.height;

const cloneCellMap = (cellMap: Map<string, string[]>) => {
    const next = new Map<string, string[]>();
    for (const [key, value] of cellMap) {
        next.set(key, [...value]);
    }
    return next;
};

const matchesConnectionBounds = (bounds: SpatialBounds | undefined, source: NodeData, target: NodeData) => {
    if (!bounds) return false;

    const sx = source.x + source.width;
    const sy = source.y + source.height / 2;
    const tx = target.x;
    const ty = target.y + target.height / 2;

    return bounds.left === Math.min(sx, tx) &&
        bounds.right === Math.max(sx, tx) &&
        bounds.top === Math.min(sy, ty) &&
        bounds.bottom === Math.max(sy, ty);
};

export interface UseCanvasStateOptions {
    projectId: string;
    initialIsDark: boolean;
    onProjectMetaUpdated?: (meta: ProjectMeta) => void;
}

export const useCanvasState = ({ projectId, initialIsDark, onProjectMetaUpdated }: UseCanvasStateOptions) => {
    const defaultBg = initialIsDark ? '#0B0C0E' : '#F5F7FA';
    const [nodes, setNodes] = useState<NodeData[]>([]);
    const [connections, setConnections] = useState<Connection[]>([]);
    const [transform, setTransform] = useState<CanvasTransform>({ x: 0, y: 0, k: 1 });
    const [canvasBg, setCanvasBg] = useState<string>(defaultBg);
    const [deletedNodes, setDeletedNodes] = useState<NodeData[]>([]);
    const [isStorageHydrated, setIsStorageHydrated] = useState(false);
    const [saveStatus, setSaveStatus] = useState<'saved' | 'saving'>('saved');
    const isStorageHydratedRef = useRef(false);
    const activeProjectIdRef = useRef(projectId);
    const onProjectMetaUpdatedRef = useRef(onProjectMetaUpdated);
    onProjectMetaUpdatedRef.current = onProjectMetaUpdated;
    const indexedDbSaveQueueRef = useRef<Promise<void>>(Promise.resolve());
    // Baseline of what the media record currently holds, so a persist can tell whether the
    // expensive media write is needed at all. Null means "unknown" and forces a write.
    const lastPersistedMediaRef = useRef<Record<string, NodeMedia> | null>(null);

    // Selection state
    const [selectedNodeIds, setSelectedNodeIds] = useState<Set<string>>(new Set());
    const [selectedConnectionId, setSelectedConnectionId] = useState<string | null>(null);
    const [selectionBox, setSelectionBox] = useState<{ x: number, y: number, w: number, h: number } | null>(null);

    // Drag state
    const [dragMode, setDragMode] = useState<DragMode | 'RESIZE_NODE' | 'SELECT'>('NONE');
    const dragModeRef = useRef(dragMode);

    // Viewport state
    const [viewportSize, setViewportSize] = useState({ width: window.innerWidth, height: window.innerHeight });

    // UI state
    const [previewMedia, setPreviewMedia] = useState<{ url: string, type: 'image' | 'video' } | null>(null);
    const [contextMenu, setContextMenu] = useState<{ 
        type: 'CANVAS' | 'NODE', 
        nodeId?: string, 
        nodeType?: any, 
        x: number, 
        y: number, 
        worldX: number, 
        worldY: number 
    } | null>(null);
    const [quickAddMenu, setQuickAddMenu] = useState<{ sourceId: string, x: number, y: number, worldX: number, worldY: number } | null>(null);
    const [showNewWorkflowDialog, setShowNewWorkflowDialog] = useState(false);
    const [isSettingsOpen, setIsSettingsOpen] = useState(false);
    const [showMinimap, setShowMinimap] = useState(true);
    const [showColorPicker, setShowColorPicker] = useState(false);
    const [nextGroupColor, setNextGroupColor] = useState('#F8C8DC');
    const [desktopPlatform, setDesktopPlatform] = useState<'WIN' | 'MAC'>(() => {
        const stored = loadState<'WIN' | 'MAC'>('canvas_desktop_platform', 'WIN');
        return stored === 'MAC' ? 'MAC' : 'WIN';
    });

    // Temp connection state
    const [tempConnection, setTempConnection] = useState<Point | null>(null);
    const [suggestedNodes, setSuggestedNodes] = useState<NodeData[]>([]);

    const isDark = canvasBg === '#0B0C0E';
    const nodeSpatialIndexCacheRef = useRef<NodeSpatialIndexData | null>(null);
    const connectionSpatialIndexCacheRef = useRef<ConnectionSpatialIndexData | null>(null);
    const heavyPersistTimeoutRef = useRef<number | null>(null);
    const heavyPersistIdleHandleRef = useRef<number | null>(null);
    const pendingHeavyPersistRef = useRef(false);
    const latestCanvasSnapshotRef = useRef<{
        nodes: NodeData[];
        connections: Connection[];
        transform: CanvasTransform;
        canvasBg: string;
        deletedNodes: NodeData[];
    }>({
        nodes,
        connections,
        transform,
        canvasBg,
        deletedNodes,
    });
    const lastHeavyPersistRef = useRef<{
        nodes: NodeData[];
        connections: Connection[];
        canvasBg: string;
        deletedNodes: NodeData[];
    }>({
        nodes,
        connections,
        canvasBg,
        deletedNodes,
    });
    const lastInteractionAtRef = useRef(0);

    latestCanvasSnapshotRef.current = {
        nodes,
        connections,
        transform,
        canvasBg,
        deletedNodes,
    };

    useEffect(() => {
        const targetBg = initialIsDark ? '#0B0C0E' : '#F5F7FA';
        setCanvasBg(prev => (prev === targetBg ? prev : targetBg));
    }, [initialIsDark]);

    useEffect(() => {
        let isCancelled = false;
        activeProjectIdRef.current = projectId;
        isStorageHydratedRef.current = false;
        setIsStorageHydrated(false);
        setSaveStatus('saved');
        lastPersistedMediaRef.current = null;

        const hydrateProject = async () => {
            try {
                const snapshot = await loadProjectSnapshot(projectId);
                if (isCancelled) return;

                const hydratedNodes = normalizeNodesForLoad(Array.isArray(snapshot?.nodes) ? snapshot!.nodes : []);
                const hydratedConnections = Array.isArray(snapshot?.connections) ? snapshot!.connections : [];
                const hydratedTransform = snapshot?.transform || { x: 0, y: 0, k: 1 };
                const hydratedDeleted = normalizeNodesForLoad(Array.isArray(snapshot?.deletedNodes) ? snapshot!.deletedNodes : []);
                const targetBg = initialIsDark ? '#0B0C0E' : '#F5F7FA';

                // Seed baselines before flipping isStorageHydratedRef so initial hydration
                // never triggers a redundant multi-MB IndexedDB media rewrite.
                lastPersistedMediaRef.current = buildMediaMap(hydratedNodes, hydratedDeleted);
                lastHeavyPersistRef.current = {
                    nodes: hydratedNodes,
                    connections: hydratedConnections,
                    canvasBg: targetBg,
                    deletedNodes: hydratedDeleted,
                };
                latestCanvasSnapshotRef.current = {
                    nodes: hydratedNodes,
                    connections: hydratedConnections,
                    transform: hydratedTransform,
                    canvasBg: targetBg,
                    deletedNodes: hydratedDeleted,
                };

                setNodes(hydratedNodes);
                setConnections(hydratedConnections);
                setTransform(hydratedTransform);
                setCanvasBg(targetBg);
                setDeletedNodes(hydratedDeleted);
            } catch (e) {
                console.warn(`Failed to hydrate project ${projectId} from IndexedDB`, e);
            } finally {
                if (!isCancelled) {
                    isStorageHydratedRef.current = true;
                    setIsStorageHydrated(true);
                }
            }
        };

        hydrateProject();

        return () => {
            isCancelled = true;
        };
    }, [projectId]);

    const persistCanvasState = useCallback((state?: {
        nodes?: NodeData[];
        connections?: Connection[];
        transform?: CanvasTransform;
        canvasBg?: string;
        deletedNodes?: NodeData[];
    }) => {
        if (!isStorageHydratedRef.current) return;

        const targetProjectId = projectId;
        const nextNodes = state?.nodes ?? latestCanvasSnapshotRef.current.nodes;
        const nextConnections = state?.connections ?? latestCanvasSnapshotRef.current.connections;
        const nextTransform = state?.transform ?? latestCanvasSnapshotRef.current.transform;
        const nextCanvasBg = state?.canvasBg ?? latestCanvasSnapshotRef.current.canvasBg;
        const nextDeletedNodes = state?.deletedNodes ?? latestCanvasSnapshotRef.current.deletedNodes;
        const snapshot: PersistedCanvasSnapshot = {
            nodes: nextNodes,
            connections: nextConnections,
            transform: nextTransform,
            canvasBg: nextCanvasBg,
            deletedNodes: nextDeletedNodes,
            updatedAt: Date.now(),
        };

        const mediaMap = buildMediaMap(snapshot.nodes, snapshot.deletedNodes);
        const mediaChanged = !isSameMediaMap(lastPersistedMediaRef.current, mediaMap);
        const mediaToWrite = mediaChanged ? mediaMap : null;
        if (mediaChanged) lastPersistedMediaRef.current = mediaMap;

        setSaveStatus('saving');
        indexedDbSaveQueueRef.current = indexedDbSaveQueueRef.current
            .catch(() => undefined)
            .then(async () => {
                await saveProjectSnapshot(targetProjectId, snapshot, mediaToWrite);
                const updatedMeta = await syncProjectMetaFromSnapshot(
                    targetProjectId,
                    snapshot.nodes,
                    mediaChanged,
                    snapshot.updatedAt,
                );
                if (updatedMeta && activeProjectIdRef.current === targetProjectId) {
                    onProjectMetaUpdatedRef.current?.(updatedMeta);
                }
            })
            .catch((e) => {
                // The in-memory baseline assumed the write landed; drop it so the next
                // persist re-writes media rather than silently skipping it forever.
                if (mediaChanged) lastPersistedMediaRef.current = null;
                console.warn(`Failed to persist project ${targetProjectId} to IndexedDB`, e);
            })
            .finally(() => {
                if (activeProjectIdRef.current === targetProjectId) {
                    setSaveStatus('saved');
                }
            });
    }, [projectId]);

    const persistTransformOnly = useCallback((nextTransform?: CanvasTransform) => {
        if (!isStorageHydratedRef.current) return;
        const targetProjectId = projectId;
        const current = latestCanvasSnapshotRef.current;
        const snapshot: PersistedCanvasSnapshot = {
            nodes: current.nodes,
            connections: current.connections,
            transform: nextTransform ?? current.transform,
            canvasBg: current.canvasBg,
            deletedNodes: current.deletedNodes,
            updatedAt: Date.now(),
        };

        indexedDbSaveQueueRef.current = indexedDbSaveQueueRef.current
            .catch(() => undefined)
            .then(() => saveProjectSnapshot(targetProjectId, snapshot, null))
            .catch((e) => {
                console.warn(`Failed to persist transform for project ${targetProjectId}`, e);
            });
    }, [projectId]);

    const clearScheduledHeavyPersist = useCallback(() => {
        if (heavyPersistTimeoutRef.current !== null) {
            window.clearTimeout(heavyPersistTimeoutRef.current);
            heavyPersistTimeoutRef.current = null;
        }

        if (heavyPersistIdleHandleRef.current !== null) {
            const cancelIdle = (window as any).cancelIdleCallback as
                ((id: number) => void) | undefined;
            if (cancelIdle) {
                cancelIdle(heavyPersistIdleHandleRef.current);
            }
            heavyPersistIdleHandleRef.current = null;
        }
    }, []);

    const getHeavyPersistDelay = useCallback((nextNodes: NodeData[]) => {
        const isGenerating = nextNodes.some(n => n.isLoading);
        const hasInlineMedia = nextNodes.some((node) => {
            if (node.audioFile || isInlineMediaUrl(node.imageSrc) || isInlineMediaUrl(node.originalImageSrc) || isInlineMediaUrl(node.videoSrc) || isInlineMediaUrl(node.audioSrc)) {
                return true;
            }
            if (node.outputArtifacts && node.outputArtifacts.some((url) => isInlineMediaUrl(url))) {
                return true;
            }
            if (node.outputOriginalArtifacts && node.outputOriginalArtifacts.some((url) => isInlineMediaUrl(url))) {
                return true;
            }
            return false;
        });
        const baseDelay = hasInlineMedia ? 240 : (isGenerating ? 1200 : 500);
        const timeSinceInteraction = Date.now() - lastInteractionAtRef.current;
        return timeSinceInteraction < 900
            ? Math.max(baseDelay, 900)
            : baseDelay;
    }, []);

    const scheduleHeavyPersist = useCallback((state?: {
        nodes?: NodeData[];
        connections?: Connection[];
        transform?: CanvasTransform;
        canvasBg?: string;
        deletedNodes?: NodeData[];
    }) => {
        if (!isStorageHydratedRef.current) return;
        if (dragModeRef.current !== 'NONE') return;

        const snapshot = {
            nodes: state?.nodes ?? latestCanvasSnapshotRef.current.nodes,
            connections: state?.connections ?? latestCanvasSnapshotRef.current.connections,
            transform: state?.transform ?? latestCanvasSnapshotRef.current.transform,
            canvasBg: state?.canvasBg ?? latestCanvasSnapshotRef.current.canvasBg,
            deletedNodes: state?.deletedNodes ?? latestCanvasSnapshotRef.current.deletedNodes,
        };

        pendingHeavyPersistRef.current = true;
        clearScheduledHeavyPersist();

        const delay = getHeavyPersistDelay(snapshot.nodes);
        heavyPersistTimeoutRef.current = window.setTimeout(() => {
            heavyPersistTimeoutRef.current = null;
            const requestIdle = (window as any).requestIdleCallback as
                ((cb: () => void, opts?: { timeout?: number }) => number) | undefined;

            const runPersist = () => {
                heavyPersistIdleHandleRef.current = null;
                pendingHeavyPersistRef.current = false;
                persistCanvasState(snapshot);
            };

            if (requestIdle) {
                heavyPersistIdleHandleRef.current = requestIdle(runPersist, { timeout: 1600 });
            } else {
                runPersist();
            }
        }, delay);
    }, [clearScheduledHeavyPersist, getHeavyPersistDelay, persistCanvasState]);

    const markInteractionActivity = useCallback(() => {
        lastInteractionAtRef.current = Date.now();
        if (!pendingHeavyPersistRef.current) return;

        clearScheduledHeavyPersist();
        if (dragModeRef.current === 'NONE') {
            scheduleHeavyPersist();
        }
    }, [clearScheduledHeavyPersist, scheduleHeavyPersist]);

    // Sync dragModeRef
    useEffect(() => {
        dragModeRef.current = dragMode;
        if (dragMode !== 'NONE') {
            lastInteractionAtRef.current = Date.now();
            clearScheduledHeavyPersist();
        } else if (pendingHeavyPersistRef.current) {
            scheduleHeavyPersist();
        }
    }, [clearScheduledHeavyPersist, dragMode, scheduleHeavyPersist]);

    // Treat any user input as interaction activity so a pending heavy-persist gets
    // rescheduled past the user's next click instead of firing during it (e.g. the
    // ~240ms timer scheduled right after a keyboard align would otherwise run a
    // synchronous JSON.stringify + localStorage.setItem burst that stalls the
    // following click). Only state-mutating actions used to bump this timestamp,
    // so plain interactions like keyboard shortcuts and clicks didn't push it.
    useEffect(() => {
        const handler = () => markInteractionActivity();
        window.addEventListener('mousedown', handler, { passive: true });
        window.addEventListener('touchstart', handler, { passive: true });
        window.addEventListener('keydown', handler);
        return () => {
            window.removeEventListener('mousedown', handler);
            window.removeEventListener('touchstart', handler);
            window.removeEventListener('keydown', handler);
        };
    }, [markInteractionActivity]);

    // Heavy persistence effect (nodes/connections/media/config)
    useEffect(() => {
        if (!isStorageHydrated) return;
        if (dragMode !== 'NONE') return;

        const hasHeavyChanges =
            lastHeavyPersistRef.current.nodes !== nodes ||
            lastHeavyPersistRef.current.connections !== connections ||
            lastHeavyPersistRef.current.canvasBg !== canvasBg ||
            lastHeavyPersistRef.current.deletedNodes !== deletedNodes;

        if (!hasHeavyChanges) return;

        lastHeavyPersistRef.current = { nodes, connections, canvasBg, deletedNodes };
        scheduleHeavyPersist({ nodes, connections, transform, canvasBg, deletedNodes });

        return () => {
            clearScheduledHeavyPersist();
        };
    }, [nodes, connections, transform, canvasBg, deletedNodes, isStorageHydrated, dragMode, clearScheduledHeavyPersist, scheduleHeavyPersist]);

    // Lightweight transform persistence effect (pan/zoom only)
    useEffect(() => {
        if (!isStorageHydrated) return;
        if (dragMode !== 'NONE') return;

        const handler = setTimeout(() => {
            persistTransformOnly(transform);
        }, 160);

        return () => clearTimeout(handler);
    }, [transform, isStorageHydrated, dragMode, persistTransformOnly]);

    // Flush pending changes when tab is hidden, refreshed, or project unmounts
    const flushPendingPersist = useCallback(async () => {
        clearScheduledHeavyPersist();
        pendingHeavyPersistRef.current = false;
        if (isStorageHydratedRef.current) {
            persistCanvasState(latestCanvasSnapshotRef.current);
        }
        await indexedDbSaveQueueRef.current.catch(() => undefined);
    }, [clearScheduledHeavyPersist, persistCanvasState]);

    useEffect(() => {
        return () => {
            clearScheduledHeavyPersist();
            if (pendingHeavyPersistRef.current && isStorageHydratedRef.current) {
                pendingHeavyPersistRef.current = false;
                persistCanvasState(latestCanvasSnapshotRef.current);
            }
        };
    }, [clearScheduledHeavyPersist, persistCanvasState]);

    useEffect(() => {
        const flushNow = () => {
            if (!isStorageHydratedRef.current) return;
            clearScheduledHeavyPersist();
            persistCanvasState(latestCanvasSnapshotRef.current);
        };

        const handleBeforeUnload = () => {
            flushNow();
        };

        const handleVisibilityChange = () => {
            if (document.visibilityState === 'hidden') {
                flushNow();
            }
        };

        window.addEventListener('beforeunload', handleBeforeUnload);
        document.addEventListener('visibilitychange', handleVisibilityChange);

        return () => {
            window.removeEventListener('beforeunload', handleBeforeUnload);
            document.removeEventListener('visibilitychange', handleVisibilityChange);
        };
    }, [clearScheduledHeavyPersist, persistCanvasState]);

    // Viewport resize handler
    useEffect(() => {
        const handleResize = () => setViewportSize({ width: window.innerWidth, height: window.innerHeight });
        window.addEventListener('resize', handleResize);
        return () => window.removeEventListener('resize', handleResize);
    }, []);

    // Reset color picker on selection change
    useEffect(() => {
        setShowColorPicker(false);
    }, [selectedNodeIds]);

    useEffect(() => {
        try {
            localStorage.setItem('canvas_desktop_platform', JSON.stringify(desktopPlatform));
        } catch (e) {
            console.warn('Failed to persist desktop platform setting', e);
        }
    }, [desktopPlatform]);

    // Screen to world coordinate conversion
    const screenToWorld = useCallback((x: number, y: number) => ({
        x: (x - transform.x) / transform.k,
        y: (y - transform.y) / transform.k,
    }), [transform]);

    // Update node data
    const updateNodeData = useCallback((id: string, updates: Partial<NodeData>) => {
        if (!updates || Object.keys(updates).length === 0) return;
        markInteractionActivity();
        setNodes(prev => {
            let changed = false;
            const next = prev.map(n => {
                if (n.id !== id) return n;

                let hasDiff = false;
                for (const key of Object.keys(updates) as (keyof NodeData)[]) {
                    if (n[key] !== updates[key]) {
                        hasDiff = true;
                        break;
                    }
                }

                if (!hasDiff) return n;
                changed = true;
                return { ...n, ...updates };
            });
            return changed ? next : prev;
        });
    }, [markInteractionActivity]);

    // Apply an authoritative node update from BackgroundTaskManager (e.g. pendingTask created / finished)
    const applyBackgroundNodeUpdate = useCallback((
        nodeId: string,
        updater: (node: NodeData) => NodeData,
        options?: { persistImmediately?: boolean }
    ): boolean => {
        if (!isStorageHydratedRef.current) return false;
        let updated = false;
        const currentNodes = latestCanvasSnapshotRef.current.nodes;
        const nextNodes = currentNodes.map((node) => {
            if (node.id !== nodeId) return node;
            const next = updater(node);
            if (next !== node) updated = true;
            return next;
        });
        if (!updated) return false;

        const nextSnapshot = {
            ...latestCanvasSnapshotRef.current,
            nodes: nextNodes,
        };
        latestCanvasSnapshotRef.current = nextSnapshot;
        lastHeavyPersistRef.current = {
            nodes: nextNodes,
            connections: nextSnapshot.connections,
            canvasBg: nextSnapshot.canvasBg,
            deletedNodes: nextSnapshot.deletedNodes,
        };
        setNodes(nextNodes);

        if (options?.persistImmediately) {
            clearScheduledHeavyPersist();
            pendingHeavyPersistRef.current = false;
            persistCanvasState(nextSnapshot);
        } else {
            scheduleHeavyPersist(nextSnapshot);
        }
        return true;
    }, [clearScheduledHeavyPersist, persistCanvasState, scheduleHeavyPersist]);

    const nodeById = useMemo(() => {
        const map = new Map<string, NodeData>();
        for (const node of nodes) map.set(node.id, node);
        return map;
    }, [nodes]);

    const nodeOrderById = useMemo(() => {
        const map = new Map<string, number>();
        for (let i = 0; i < nodes.length; i++) {
            map.set(nodes[i].id, i);
        }
        return map;
    }, [nodes]);

    const connectionOrderById = useMemo(() => {
        const map = new Map<string, number>();
        for (let i = 0; i < connections.length; i++) {
            map.set(connections[i].id, i);
        }
        return map;
    }, [connections]);

    const nodeSpatialIndex = useMemo(() => {
        const prevIndex = nodeSpatialIndexCacheRef.current;
        if (prevIndex && nodes.length === prevIndex.geometryById.size + 1) {
            let appendedNode: NodeData | null = null;
            let canAppendIncrementally = true;

            for (const node of nodes) {
                const prevBounds = prevIndex.geometryById.get(node.id);
                if (!prevBounds) {
                    if (appendedNode) {
                        canAppendIncrementally = false;
                        break;
                    }
                    appendedNode = node;
                    continue;
                }

                if (!matchesNodeBounds(prevBounds, node)) {
                    canAppendIncrementally = false;
                    break;
                }
            }

            if (canAppendIncrementally && appendedNode) {
                const left = appendedNode.x;
                const top = appendedNode.y;
                const right = appendedNode.x + appendedNode.width;
                const bottom = appendedNode.y + appendedNode.height;
                const nextCellMap = cloneCellMap(prevIndex.cellMap);
                const nextBoundsById = new Map(prevIndex.boundsById);
                const nextGeometryById = new Map(prevIndex.geometryById);
                const nextOverflowIds = [...prevIndex.overflowIds];

                nextBoundsById.set(appendedNode.id, { left, top, right, bottom, node: appendedNode });
                nextGeometryById.set(appendedNode.id, { left, top, right, bottom });

                const minCellX = Math.floor(left / SPATIAL_HASH_CELL_SIZE);
                const maxCellX = Math.floor(right / SPATIAL_HASH_CELL_SIZE);
                const minCellY = Math.floor(top / SPATIAL_HASH_CELL_SIZE);
                const maxCellY = Math.floor(bottom / SPATIAL_HASH_CELL_SIZE);
                const cells = (maxCellX - minCellX + 1) * (maxCellY - minCellY + 1);

                if (cells > MAX_INDEXED_CELLS_PER_NODE) {
                    nextOverflowIds.push(appendedNode.id);
                } else {
                    for (let cx = minCellX; cx <= maxCellX; cx++) {
                        for (let cy = minCellY; cy <= maxCellY; cy++) {
                            const key = toCellKey(cx, cy);
                            const list = nextCellMap.get(key);
                            if (list) {
                                list.push(appendedNode.id);
                            } else {
                                nextCellMap.set(key, [appendedNode.id]);
                            }
                        }
                    }
                }

                const appendedIndex: NodeSpatialIndexData = {
                    cellMap: nextCellMap,
                    boundsById: nextBoundsById,
                    overflowIds: nextOverflowIds,
                    geometryById: nextGeometryById,
                };
                nodeSpatialIndexCacheRef.current = appendedIndex;
                return appendedIndex;
            }
        }

        if (prevIndex && prevIndex.geometryById.size === nodes.length) {
            let geometryUnchanged = true;
            const changedRefs: NodeData[] = [];

            for (const node of nodes) {
                if (!matchesNodeBounds(prevIndex.geometryById.get(node.id), node)) {
                    geometryUnchanged = false;
                    break;
                }

                if (prevIndex.boundsById.get(node.id)?.node !== node) {
                    changedRefs.push(node);
                }
            }

            if (geometryUnchanged) {
                if (changedRefs.length === 0) {
                    return prevIndex;
                }

                const refreshedBoundsById = new Map(prevIndex.boundsById);
                for (const node of changedRefs) {
                    const prevBounds = refreshedBoundsById.get(node.id);
                    if (!prevBounds) continue;
                    refreshedBoundsById.set(node.id, { ...prevBounds, node });
                }

                const refreshedIndex: NodeSpatialIndexData = {
                    cellMap: prevIndex.cellMap,
                    boundsById: refreshedBoundsById,
                    overflowIds: prevIndex.overflowIds,
                    geometryById: prevIndex.geometryById,
                };
                nodeSpatialIndexCacheRef.current = refreshedIndex;
                return refreshedIndex;
            }
        }

        const cellMap = new Map<string, string[]>();
        const boundsById = new Map<string, { left: number; top: number; right: number; bottom: number; node: NodeData }>();
        const overflowIds: string[] = [];
        const geometryById = new Map<string, SpatialBounds>();

        for (const node of nodes) {
            const left = node.x;
            const top = node.y;
            const right = node.x + node.width;
            const bottom = node.y + node.height;
            boundsById.set(node.id, { left, top, right, bottom, node });
            geometryById.set(node.id, { left, top, right, bottom });

            const minCellX = Math.floor(left / SPATIAL_HASH_CELL_SIZE);
            const maxCellX = Math.floor(right / SPATIAL_HASH_CELL_SIZE);
            const minCellY = Math.floor(top / SPATIAL_HASH_CELL_SIZE);
            const maxCellY = Math.floor(bottom / SPATIAL_HASH_CELL_SIZE);
            const cells = (maxCellX - minCellX + 1) * (maxCellY - minCellY + 1);

            if (cells > MAX_INDEXED_CELLS_PER_NODE) {
                overflowIds.push(node.id);
                continue;
            }

            for (let cx = minCellX; cx <= maxCellX; cx++) {
                for (let cy = minCellY; cy <= maxCellY; cy++) {
                    const key = toCellKey(cx, cy);
                    const list = cellMap.get(key);
                    if (list) {
                        list.push(node.id);
                    } else {
                        cellMap.set(key, [node.id]);
                    }
                }
            }
        }

        const nextIndex: NodeSpatialIndexData = { cellMap, boundsById, overflowIds, geometryById };
        nodeSpatialIndexCacheRef.current = nextIndex;
        return nextIndex;
    }, [nodes]);

    const connectionSpatialIndex = useMemo(() => {
        const prevIndex = connectionSpatialIndexCacheRef.current;
        if (prevIndex) {
            let geometryUnchanged = true;
            let refsUnchanged = true;
            let validConnectionCount = 0;

            for (const conn of connections) {
                const source = nodeById.get(conn.sourceId);
                const target = nodeById.get(conn.targetId);
                if (!source || !target) {
                    geometryUnchanged = false;
                    break;
                }

                validConnectionCount += 1;
                if (!matchesConnectionBounds(prevIndex.geometryById.get(conn.id), source, target)) {
                    geometryUnchanged = false;
                    break;
                }

                if (refsUnchanged && prevIndex.boundsById.get(conn.id)?.conn !== conn) {
                    refsUnchanged = false;
                }
            }

            if (geometryUnchanged && prevIndex.geometryById.size === validConnectionCount) {
                if (refsUnchanged) {
                    return prevIndex;
                }

                const refreshedBoundsById = new Map<string, SpatialBounds & { conn: Connection }>();
                for (const conn of connections) {
                    const prevBounds = prevIndex.boundsById.get(conn.id);
                    if (!prevBounds) continue;
                    refreshedBoundsById.set(conn.id, {
                        left: prevBounds.left,
                        top: prevBounds.top,
                        right: prevBounds.right,
                        bottom: prevBounds.bottom,
                        conn,
                    });
                }

                const refreshedIndex: ConnectionSpatialIndexData = {
                    cellMap: prevIndex.cellMap,
                    boundsById: refreshedBoundsById,
                    overflowIds: prevIndex.overflowIds,
                    geometryById: prevIndex.geometryById,
                };
                connectionSpatialIndexCacheRef.current = refreshedIndex;
                return refreshedIndex;
            }
        }

        const cellMap = new Map<string, string[]>();
        const boundsById = new Map<string, { left: number; top: number; right: number; bottom: number; conn: Connection }>();
        const overflowIds: string[] = [];
        const geometryById = new Map<string, SpatialBounds>();

        for (const conn of connections) {
            const source = nodeById.get(conn.sourceId);
            const target = nodeById.get(conn.targetId);
            if (!source || !target) continue;

            const sx = source.x + source.width;
            const sy = source.y + source.height / 2;
            const tx = target.x;
            const ty = target.y + target.height / 2;

            const left = Math.min(sx, tx);
            const right = Math.max(sx, tx);
            const top = Math.min(sy, ty);
            const bottom = Math.max(sy, ty);
            boundsById.set(conn.id, { left, top, right, bottom, conn });
            geometryById.set(conn.id, { left, top, right, bottom });

            const minCellX = Math.floor(left / SPATIAL_HASH_CELL_SIZE);
            const maxCellX = Math.floor(right / SPATIAL_HASH_CELL_SIZE);
            const minCellY = Math.floor(top / SPATIAL_HASH_CELL_SIZE);
            const maxCellY = Math.floor(bottom / SPATIAL_HASH_CELL_SIZE);
            const cells = (maxCellX - minCellX + 1) * (maxCellY - minCellY + 1);

            if (cells > MAX_INDEXED_CELLS_PER_CONNECTION) {
                overflowIds.push(conn.id);
                continue;
            }

            for (let cx = minCellX; cx <= maxCellX; cx++) {
                for (let cy = minCellY; cy <= maxCellY; cy++) {
                    const key = toCellKey(cx, cy);
                    const list = cellMap.get(key);
                    if (list) {
                        list.push(conn.id);
                    } else {
                        cellMap.set(key, [conn.id]);
                    }
                }
            }
        }

        const nextIndex: ConnectionSpatialIndexData = { cellMap, boundsById, overflowIds, geometryById };
        connectionSpatialIndexCacheRef.current = nextIndex;
        return nextIndex;
    }, [connections, nodeById]);

    const getNodesIntersectingBounds = useCallback((left: number, top: number, right: number, bottom: number) => {
        const minCellX = Math.floor(left / SPATIAL_HASH_CELL_SIZE);
        const maxCellX = Math.floor(right / SPATIAL_HASH_CELL_SIZE);
        const minCellY = Math.floor(top / SPATIAL_HASH_CELL_SIZE);
        const maxCellY = Math.floor(bottom / SPATIAL_HASH_CELL_SIZE);

        const seen = new Set<string>();
        const result: NodeData[] = [];

        const tryPush = (nodeId: string) => {
            if (seen.has(nodeId)) return;
            seen.add(nodeId);
            const bounds = nodeSpatialIndex.boundsById.get(nodeId);
            if (!bounds) return;
            if (bounds.right < left ||
                bounds.left > right ||
                bounds.bottom < top ||
                bounds.top > bottom) {
                return;
            }
            result.push(bounds.node);
        };

        for (let cx = minCellX; cx <= maxCellX; cx++) {
            for (let cy = minCellY; cy <= maxCellY; cy++) {
                const ids = nodeSpatialIndex.cellMap.get(toCellKey(cx, cy));
                if (!ids) continue;
                for (const id of ids) tryPush(id);
            }
        }

        for (const id of nodeSpatialIndex.overflowIds) tryPush(id);

        result.sort((a, b) => (nodeOrderById.get(a.id) || 0) - (nodeOrderById.get(b.id) || 0));
        return result;
    }, [nodeSpatialIndex, nodeOrderById]);

    // Calculate visible nodes with spatial hash query
    const visibleNodes = useMemo(() => {
        if (viewportSize.width === 0 || viewportSize.height === 0) return nodes;

        const cullBufferWorld = Math.max(
            MIN_PRELOAD_NODE_BUFFER_WORLD,
            VIEWPORT_CULL_BUFFER_PX / Math.max(transform.k, 0.001)
        );
        const viewportLeft = -transform.x / transform.k - cullBufferWorld;
        const viewportTop = -transform.y / transform.k - cullBufferWorld;
        const viewportRight = (viewportSize.width - transform.x) / transform.k + cullBufferWorld;
        const viewportBottom = (viewportSize.height - transform.y) / transform.k + cullBufferWorld;

        const minCellX = Math.floor(viewportLeft / SPATIAL_HASH_CELL_SIZE);
        const maxCellX = Math.floor(viewportRight / SPATIAL_HASH_CELL_SIZE);
        const minCellY = Math.floor(viewportTop / SPATIAL_HASH_CELL_SIZE);
        const maxCellY = Math.floor(viewportBottom / SPATIAL_HASH_CELL_SIZE);

        const seen = new Set<string>();
        const result: NodeData[] = [];

        const tryPush = (nodeId: string) => {
            if (seen.has(nodeId)) return;
            seen.add(nodeId);
            const bounds = nodeSpatialIndex.boundsById.get(nodeId);
            if (!bounds) return;
            if (bounds.right < viewportLeft ||
                bounds.left > viewportRight ||
                bounds.bottom < viewportTop ||
                bounds.top > viewportBottom) {
                return;
            }
            result.push(bounds.node);
        };

        for (let cx = minCellX; cx <= maxCellX; cx++) {
            for (let cy = minCellY; cy <= maxCellY; cy++) {
                const ids = nodeSpatialIndex.cellMap.get(toCellKey(cx, cy));
                if (!ids) continue;
                for (const id of ids) tryPush(id);
            }
        }

        for (const id of nodeSpatialIndex.overflowIds) tryPush(id);

        result.sort((a, b) => (nodeOrderById.get(a.id) || 0) - (nodeOrderById.get(b.id) || 0));
        return result;
    }, [nodeSpatialIndex, nodeOrderById, transform, viewportSize]);

    const visibleNodeIds = useMemo(() => new Set(visibleNodes.map(n => n.id)), [visibleNodes]);

    // Calculate visible connections
    const visibleConnections = useMemo(() => {
        if (viewportSize.width === 0 || viewportSize.height === 0 || connections.length <= 2000) return connections;

        const cullBufferWorld = Math.max(
            MIN_PRELOAD_NODE_BUFFER_WORLD,
            VIEWPORT_CULL_BUFFER_PX / Math.max(transform.k, 0.001)
        );
        const viewportLeft = -transform.x / transform.k - cullBufferWorld;
        const viewportTop = -transform.y / transform.k - cullBufferWorld;
        const viewportRight = (viewportSize.width - transform.x) / transform.k + cullBufferWorld;
        const viewportBottom = (viewportSize.height - transform.y) / transform.k + cullBufferWorld;

        const minCellX = Math.floor(viewportLeft / SPATIAL_HASH_CELL_SIZE);
        const maxCellX = Math.floor(viewportRight / SPATIAL_HASH_CELL_SIZE);
        const minCellY = Math.floor(viewportTop / SPATIAL_HASH_CELL_SIZE);
        const maxCellY = Math.floor(viewportBottom / SPATIAL_HASH_CELL_SIZE);

        const seen = new Set<string>();
        const result: Connection[] = [];

        const tryPush = (connectionId: string) => {
            if (seen.has(connectionId)) return;
            seen.add(connectionId);
            const bounds = connectionSpatialIndex.boundsById.get(connectionId);
            if (!bounds) return;
            if (bounds.right < viewportLeft ||
                bounds.left > viewportRight ||
                bounds.bottom < viewportTop ||
                bounds.top > viewportBottom) {
                return;
            }
            result.push(bounds.conn);
        };

        for (let cx = minCellX; cx <= maxCellX; cx++) {
            for (let cy = minCellY; cy <= maxCellY; cy++) {
                const ids = connectionSpatialIndex.cellMap.get(toCellKey(cx, cy));
                if (!ids) continue;
                for (const id of ids) tryPush(id);
            }
        }

        for (const id of connectionSpatialIndex.overflowIds) tryPush(id);

        result.sort((a, b) => (connectionOrderById.get(a.id) || 0) - (connectionOrderById.get(b.id) || 0));
        return result;
    }, [connectionSpatialIndex, connectionOrderById, transform, viewportSize]);

    return {
        // Core state
        nodes, setNodes,
        connections, setConnections,
        transform, setTransform,
        canvasBg, setCanvasBg,
        deletedNodes, setDeletedNodes,
        
        // Selection
        selectedNodeIds, setSelectedNodeIds,
        selectedConnectionId, setSelectedConnectionId,
        selectionBox, setSelectionBox,
        
        // Drag
        dragMode, setDragMode,
        dragModeRef,
        
        // Viewport
        viewportSize, setViewportSize,
        visibleNodes,
        visibleNodeIds,
        visibleConnections,
        nodeById,
        getNodesIntersectingBounds,
        
        // UI state
        previewMedia, setPreviewMedia,
        contextMenu, setContextMenu,
        quickAddMenu, setQuickAddMenu,
        showNewWorkflowDialog, setShowNewWorkflowDialog,
        isSettingsOpen, setIsSettingsOpen,
        showMinimap, setShowMinimap,
        showColorPicker, setShowColorPicker,
        nextGroupColor, setNextGroupColor,
        desktopPlatform, setDesktopPlatform,
        
        // Temp connection
        tempConnection, setTempConnection,
        suggestedNodes, setSuggestedNodes,
        
        // Computed
        isDark,
        isStorageHydrated,
        saveStatus,
        
        // Utils
        screenToWorld,
        updateNodeData,
        applyBackgroundNodeUpdate,
        markInteractionActivity,
        flushPendingPersist,
    };
};
