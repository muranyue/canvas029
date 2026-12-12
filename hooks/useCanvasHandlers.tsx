import { useCallback, useEffect, useRef, useState } from 'react';
import { NodeData, CanvasTransform, Point, NodeType, Connection } from '../types';
import { AUDIO_NODE_HEIGHT, AUDIO_NODE_WIDTH, calculateImportDimensions, createDisplayImageSrc } from './useNodeOperations';
import { getCanvasMediaFileKind } from '../services/mode/video/sd2Assets';

const ALIGNMENT_SNAP_DISTANCE_PX = 10;

export interface AlignmentGuides {
    vertical: number[];
    horizontal: number[];
}

// ========== Types ==========
interface CanvasRefs {
    containerRef: { current: HTMLDivElement | null };
    dragStartRef: { current: { x: number; y: number; w?: number; h?: number; nodeId?: string; initialNodeX?: number; direction?: string } };
    initialTransformRef: { current: CanvasTransform };
    initialNodePositionsRef: { current: Map<string, { x: number; y: number }> };
    connectionStartRef: { current: { nodeId: string; type: 'source' | 'target' } | null };
    lastMousePosRef: { current: Point };
    replaceImageRef: { current: HTMLInputElement | null };
    nodeToReplaceRef: { current: string | null };
    draggingNodesRef: { current: Set<string> };
    touchStartRef: { current: { x: number; y: number; dist: number; centerX: number; centerY: number } | null };
    spacePressed: { current: boolean };
}

interface CanvasStateSetters {
    nodes: NodeData[];
    deletedNodes: NodeData[];
    connections: Connection[];
    transform: CanvasTransform;
    selectedNodeIds: Set<string>;
    selectedConnectionId: string | null;
    dragMode: string;
    contextMenu: any;
    quickAddMenu: any;
    showColorPicker: boolean;
    bulkConnectSourceIds: Set<string> | null;
    desktopPlatform: 'WIN' | 'MAC';
    setNodes: (value: NodeData[] | ((prev: NodeData[]) => NodeData[])) => void;
    setConnections: (value: Connection[] | ((prev: Connection[]) => Connection[])) => void;
    setTransform: (value: CanvasTransform | ((prev: CanvasTransform) => CanvasTransform)) => void;
    setDeletedNodes: (value: NodeData[] | ((prev: NodeData[]) => NodeData[])) => void;
    setSelectedNodeIds: (value: Set<string> | ((prev: Set<string>) => Set<string>)) => void;
    setSelectedConnectionId: (value: string | null | ((prev: string | null) => string | null)) => void;
    setSelectionBox: (value: { x: number; y: number; w: number; h: number } | null | ((prev: { x: number; y: number; w: number; h: number } | null) => { x: number; y: number; w: number; h: number } | null)) => void;
    setDragMode: (value: any) => void;
    setTempConnection: (value: Point | null | ((prev: Point | null) => Point | null)) => void;
    setSuggestedNodes: (value: NodeData[] | ((prev: NodeData[]) => NodeData[])) => void;
    setContextMenu: (value: any) => void;
    setQuickAddMenu: (value: any) => void;
    setShowNewWorkflowDialog: (value: boolean | ((prev: boolean) => boolean)) => void;
    setPreviewMedia: (value: { url: string; type: 'image' | 'video' } | null | ((prev: { url: string; type: 'image' | 'video' } | null) => { url: string; type: 'image' | 'video' } | null)) => void;
    setCanvasBg: (value: string | ((prev: string) => string)) => void;
    setShowColorPicker: (value: boolean | ((prev: boolean) => boolean)) => void;
    setNextGroupColor: (value: string | ((prev: string) => string)) => void;
    setDraggingNodeIds: (value: Set<string> | ((prev: Set<string>) => Set<string>)) => void;
    setBulkConnectSourceIds: (value: Set<string> | null | ((prev: Set<string> | null) => Set<string> | null)) => void;
    getNodesIntersectingBounds: (left: number, top: number, right: number, bottom: number) => NodeData[];
    screenToWorld: (x: number, y: number) => Point;
    updateNodeData: (id: string, updates: Partial<NodeData>) => void;
    markInteractionActivity: () => void;
}

interface CanvasOperations {
    addNode: (type: NodeType, x: number, y: number, overrides?: Partial<NodeData>) => NodeData;
    addAudioNodeFromFile: (file: File, x?: number, y?: number) => Promise<NodeData | null>;
    generateId: () => string;
    createConnection: (sourceId: string, targetId: string) => void;
    createConnections: (sourceIds: string[], targetId: string) => void;
}

// Serialize each graph item separately so a large canvas does not exceed the
// JavaScript maximum string length while building one monolithic JSON string.
const serializeJsonArrayParts = <T,>(items: T[], label: string): BlobPart[] => {
    const parts: BlobPart[] = ['['];

    items.forEach((item, index) => {
        let serialized: string | undefined;
        try {
            serialized = JSON.stringify(item);
        } catch (error) {
            const detail = error instanceof Error ? error.message : String(error);
            throw new Error(`${label}[${index}] could not be serialized: ${detail}`);
        }

        if (serialized === undefined) {
            throw new Error(`${label}[${index}] could not be serialized.`);
        }

        if (index > 0) parts.push(',');
        parts.push(serialized);
    });

    parts.push(']');
    return parts;
};

const serializeJsonObjectParts = (object: Record<string, string>, label: string): BlobPart[] => {
    const entries = Object.entries(object);
    const parts: BlobPart[] = ['{'];

    entries.forEach(([key, value], index) => {
        if (index > 0) parts.push(',');
        let serializedValue: string | undefined;
        try {
            serializedValue = JSON.stringify(value);
        } catch (error) {
            const detail = error instanceof Error ? error.message : String(error);
            throw new Error(`${label}.${key} could not be serialized: ${detail}`);
        }
        if (serializedValue === undefined) {
            throw new Error(`${label}.${key} could not be serialized.`);
        }
        parts.push(JSON.stringify(key), ':', serializedValue);
    });

    parts.push('}');
    return parts;
};

const WORKFLOW_MEDIA_FIELDS = ['imageSrc', 'originalImageSrc', 'videoSrc', 'audioSrc', 'outputArtifacts', 'outputOriginalArtifacts'] as const;
type WorkflowMediaRef = { $mediaRef: string };

const isWorkflowMediaRef = (value: unknown): value is WorkflowMediaRef => (
    !!value && typeof value === 'object' && '$mediaRef' in value &&
    typeof (value as { $mediaRef?: unknown }).$mediaRef === 'string'
);

const createWorkflowMediaSerializer = (nodes: NodeData[], deletedNodes: NodeData[]) => {
    const mediaIds = new Map<string, string>();
    const media: Record<string, string> = {};
    let nextMediaId = 1;

    const getMediaRef = (value: string): WorkflowMediaRef => {
        let id = mediaIds.get(value);
        if (!id) {
            id = `media-${nextMediaId++}`;
            mediaIds.set(value, id);
            media[id] = value;
        }
        return { $mediaRef: id };
    };

    const serializeNode = (node: NodeData): Record<string, unknown> => {
        const serialized: Record<string, unknown> = { ...node };
        // File objects cannot be restored from JSON; keep filename metadata only.
        delete serialized.audioFile;

        for (const field of WORKFLOW_MEDIA_FIELDS) {
            const value = node[field as keyof NodeData];
            if (typeof value === 'string' && value.length > 0) {
                serialized[field] = getMediaRef(value);
            } else if (Array.isArray(value)) {
                serialized[field] = value.map((item) => (
                    typeof item === 'string' && item.length > 0 ? getMediaRef(item) : item
                ));
            }
        }
        return serialized;
    };

    return {
        media,
        nodes: nodes.map(serializeNode),
        deletedNodes: deletedNodes.map(serializeNode),
    };
};

const restoreWorkflowMedia = (items: unknown, media: unknown): NodeData[] => {
    if (!Array.isArray(items)) return [];
    const mediaMap = media && typeof media === 'object' ? media as Record<string, unknown> : {};
    const resolve = (value: unknown): unknown => {
        if (!isWorkflowMediaRef(value)) return value;
        const restored = mediaMap[value.$mediaRef];
        return typeof restored === 'string' ? restored : '';
    };

    return items.map((rawItem) => {
        if (!rawItem || typeof rawItem !== 'object') return rawItem as NodeData;
        const node = { ...(rawItem as Record<string, unknown>) };
        for (const field of WORKFLOW_MEDIA_FIELDS) {
            const value = node[field];
            if (isWorkflowMediaRef(value)) node[field] = resolve(value);
            else if (Array.isArray(value)) node[field] = value.map(resolve);
        }
        return node as unknown as NodeData;
    });
};

export interface UseCanvasHandlersProps {
    refs: CanvasRefs;
    state: CanvasStateSetters;
    ops: CanvasOperations;
}

export const useCanvasHandlers = ({ refs, state, ops }: UseCanvasHandlersProps) => {
    const {
        containerRef, dragStartRef, initialTransformRef, initialNodePositionsRef,
        connectionStartRef, lastMousePosRef,
        replaceImageRef, nodeToReplaceRef, draggingNodesRef, touchStartRef, spacePressed,
    } = refs;

    const {
        nodes, deletedNodes, connections, transform, selectedNodeIds, selectedConnectionId, dragMode,
        contextMenu, quickAddMenu, showColorPicker, bulkConnectSourceIds, desktopPlatform,
        setNodes, setConnections, setTransform, setDeletedNodes,
        setSelectedNodeIds, setSelectedConnectionId, setSelectionBox, setDragMode,
        setTempConnection, setSuggestedNodes, setContextMenu, setQuickAddMenu,
        setShowNewWorkflowDialog, setPreviewMedia, setCanvasBg, setShowColorPicker, setNextGroupColor, setDraggingNodeIds,
        setBulkConnectSourceIds,
        getNodesIntersectingBounds, screenToWorld, updateNodeData, markInteractionActivity,
    } = state;

    const {
        addNode, addAudioNodeFromFile, generateId, createConnection, createConnections,
    } = ops;

    const transformLiveRef = useRef(transform);
    const pendingTransformRef = useRef<CanvasTransform | null>(null);
    const transformRafRef = useRef<number | null>(null);
    const pendingNodeDragRef = useRef<{ id: string; clientX: number; clientY: number; selection: Set<string> } | null>(null);
    const pendingNodeDragDeltaRef = useRef<{ dx: number; dy: number } | null>(null);
    const nodeDragRafRef = useRef<number | null>(null);
    const dragNodeIndexRef = useRef<Map<string, number> | null>(null);
    const dragShouldReorderRef = useRef(false);
    const pendingSingleNodeGroupJoinRef = useRef<string | null>(null);
    const [alignmentGuides, setAlignmentGuides] = useState<AlignmentGuides | null>(null);

    useEffect(() => {
        // Do not overwrite a newer wheel value waiting for the RAF flush.
        if (pendingTransformRef.current === null) {
            transformLiveRef.current = transform;
        }
    }, [transform]);

    // Snap zoom ratio to stable steps to reduce text/icon blur at problematic fractional scales.
    const snapZoomScale = useCallback((value: number): number => {
        const clamped = Math.min(Math.max(0.2, value), 2.5);
        return Math.round(clamped * 20) / 20; // 0.05 step
    }, []);

    const flushScheduledTransform = useCallback(() => {
        transformRafRef.current = null;
        const next = pendingTransformRef.current;
        if (!next) return;
        pendingTransformRef.current = null;
        setTransform(next);
    }, [setTransform]);

    const scheduleTransform = useCallback((next: CanvasTransform) => {
        transformLiveRef.current = next;
        pendingTransformRef.current = next;
        if (transformRafRef.current !== null) return;
        transformRafRef.current = window.requestAnimationFrame(flushScheduledTransform);
    }, [flushScheduledTransform]);

    const cancelScheduledTransform = useCallback(() => {
        pendingTransformRef.current = null;
        if (transformRafRef.current !== null) {
            window.cancelAnimationFrame(transformRafRef.current);
            transformRafRef.current = null;
        }
    }, []);

    const getSnappedNodeDrag = useCallback((dx: number, dy: number) => {
        const movingNodeIds = draggingNodesRef.current;
        const movingNodes = nodes.filter(node => movingNodeIds.has(node.id));
        const stationaryNodes = nodes.filter(node => !movingNodeIds.has(node.id));

        if (movingNodes.length === 0 || stationaryNodes.length === 0) {
            setAlignmentGuides(previous => previous === null ? previous : null);
            return { dx, dy };
        }

        const movingBounds = movingNodes.reduce((bounds, node) => {
            const initial = initialNodePositionsRef.current.get(node.id);
            if (!initial) return bounds;

            const left = initial.x + dx;
            const top = initial.y + dy;
            return {
                left: Math.min(bounds.left, left),
                top: Math.min(bounds.top, top),
                right: Math.max(bounds.right, left + node.width),
                bottom: Math.max(bounds.bottom, top + node.height),
            };
        }, {
            left: Infinity,
            top: Infinity,
            right: -Infinity,
            bottom: -Infinity,
        });

        if (!Number.isFinite(movingBounds.left) || !Number.isFinite(movingBounds.top)) {
            setAlignmentGuides(previous => previous === null ? previous : null);
            return { dx, dy };
        }

        const verticalCandidates = stationaryNodes.flatMap(node => [
            node.x,
            node.x + node.width / 2,
            node.x + node.width,
        ]);
        const horizontalCandidates = stationaryNodes.flatMap(node => [
            node.y,
            node.y + node.height / 2,
            node.y + node.height,
        ]);
        const movingVertical = [
            movingBounds.left,
            (movingBounds.left + movingBounds.right) / 2,
            movingBounds.right,
        ];
        const movingHorizontal = [
            movingBounds.top,
            (movingBounds.top + movingBounds.bottom) / 2,
            movingBounds.bottom,
        ];
        const zoom = Math.max(transformLiveRef.current.k, 0.01);
        const snapDistance = ALIGNMENT_SNAP_DISTANCE_PX / zoom;

        const findSnap = (movingPositions: number[], candidates: number[]) => {
            let best: { distance: number; offset: number; position: number } | null = null;
            movingPositions.forEach(movingPosition => {
                candidates.forEach(candidate => {
                    const distance = Math.abs(candidate - movingPosition);
                    if (distance <= snapDistance && (!best || distance < best.distance)) {
                        best = {
                            distance,
                            offset: candidate - movingPosition,
                            position: candidate,
                        };
                    }
                });
            });
            return best;
        };

        const verticalSnap = findSnap(movingVertical, verticalCandidates);
        const horizontalSnap = findSnap(movingHorizontal, horizontalCandidates);
        const nextGuides: AlignmentGuides | null = verticalSnap || horizontalSnap
            ? {
                vertical: verticalSnap ? [verticalSnap.position] : [],
                horizontal: horizontalSnap ? [horizontalSnap.position] : [],
            }
            : null;
        setAlignmentGuides(previous => {
            if (previous === nextGuides) return previous;
            if (!previous || !nextGuides) return nextGuides;
            if (
                previous.vertical[0] === nextGuides.vertical[0] &&
                previous.horizontal[0] === nextGuides.horizontal[0]
            ) {
                return previous;
            }
            return nextGuides;
        });

        return {
            dx: dx + (verticalSnap?.offset || 0),
            dy: dy + (horizontalSnap?.offset || 0),
        };
    }, [draggingNodesRef, initialNodePositionsRef, nodes]);

    const flushScheduledNodeDrag = useCallback(() => {
        nodeDragRafRef.current = null;
        const delta = pendingNodeDragDeltaRef.current;
        pendingNodeDragDeltaRef.current = null;
        if (!delta) return;

        const movingNodeIds = draggingNodesRef.current;
        if (movingNodeIds.size === 0) return;

        setNodes(prev => {
            let idToIndex = dragNodeIndexRef.current;
            if (!idToIndex || idToIndex.size !== prev.length) {
                idToIndex = new Map(prev.map((node, idx) => [node.id, idx]));
                dragNodeIndexRef.current = idToIndex;
            }

            let missingIndex = false;
            for (const id of movingNodeIds) {
                if (!idToIndex.has(id)) {
                    missingIndex = true;
                    break;
                }
            }
            if (missingIndex) {
                idToIndex = new Map(prev.map((node, idx) => [node.id, idx]));
                dragNodeIndexRef.current = idToIndex;
            }

            let next: NodeData[] | null = null;
            for (const id of movingNodeIds) {
                const idx = idToIndex.get(id);
                if (idx === undefined) continue;

                const currentNode = prev[idx];
                const initial = initialNodePositionsRef.current.get(id);
                if (!currentNode || !initial) continue;

                const nextX = initial.x + delta.dx;
                const nextY = initial.y + delta.dy;
                if (currentNode.x === nextX && currentNode.y === nextY) continue;

                if (!next) next = prev.slice();
                next[idx] = { ...currentNode, x: nextX, y: nextY };
            }

            return next ?? prev;
        });
    }, [draggingNodesRef, initialNodePositionsRef, setNodes]);

    const scheduleNodeDrag = useCallback((dx: number, dy: number) => {
        pendingNodeDragDeltaRef.current = getSnappedNodeDrag(dx, dy);
        if (nodeDragRafRef.current !== null) return;
        nodeDragRafRef.current = window.requestAnimationFrame(flushScheduledNodeDrag);
    }, [flushScheduledNodeDrag, getSnappedNodeDrag]);

    const cancelScheduledNodeDrag = useCallback(() => {
        pendingNodeDragDeltaRef.current = null;
        dragNodeIndexRef.current = null;
        setAlignmentGuides(null);
        if (nodeDragRafRef.current !== null) {
            window.cancelAnimationFrame(nodeDragRafRef.current);
            nodeDragRafRef.current = null;
        }
    }, []);

    const flushNodeDragNow = useCallback(() => {
        if (nodeDragRafRef.current !== null) {
            window.cancelAnimationFrame(nodeDragRafRef.current);
            nodeDragRafRef.current = null;
        }
        if (pendingNodeDragDeltaRef.current) {
            flushScheduledNodeDrag();
        }
    }, [flushScheduledNodeDrag]);

    const commitSingleNodeGroupJoin = useCallback(() => {
        const draggedNodeId = pendingSingleNodeGroupJoinRef.current;
        pendingSingleNodeGroupJoinRef.current = null;
        if (!draggedNodeId) return;

        setNodes(prev => {
            const draggedIndex = prev.findIndex(node => node.id === draggedNodeId);
            if (draggedIndex === -1) return prev;

            const draggedNode = prev[draggedIndex];
            if (draggedNode.type === NodeType.GROUP) return prev;

            const containingGroups = prev
                .map((node, index) => ({ node, index }))
                .filter(({ node }) => node.type === NodeType.GROUP && node.id !== draggedNodeId)
                .filter(({ node }) =>
                    draggedNode.x >= node.x &&
                    draggedNode.x + draggedNode.width <= node.x + node.width &&
                    draggedNode.y >= node.y &&
                    draggedNode.y + draggedNode.height <= node.y + node.height
                );

            if (containingGroups.length === 0) return prev;

            containingGroups.sort((a, b) => {
                if (a.index !== b.index) return b.index - a.index;
                return (a.node.width * a.node.height) - (b.node.width * b.node.height);
            });

            const targetGroup = containingGroups[0].node;
            const targetGroupIndex = containingGroups[0].index;
            let insertAfter = targetGroupIndex;

            for (let i = targetGroupIndex + 1; i < prev.length; i++) {
                const node = prev[i];
                if (node.id === draggedNodeId) continue;
                const isInsideTargetGroup =
                    node.x >= targetGroup.x &&
                    node.x + node.width <= targetGroup.x + targetGroup.width &&
                    node.y >= targetGroup.y &&
                    node.y + node.height <= targetGroup.y + targetGroup.height;

                if (isInsideTargetGroup) {
                    insertAfter = i;
                }
            }

            const next = prev.slice();
            const [movedNode] = next.splice(draggedIndex, 1);
            let insertIndex = insertAfter + 1;
            if (draggedIndex < insertIndex) insertIndex -= 1;

            if (insertIndex === draggedIndex) return prev;

            next.splice(insertIndex, 0, movedNode);
            return next;
        });
    }, [setNodes]);

    const commitDraggedNodeReorder = useCallback(() => {
        const shouldReorder = dragShouldReorderRef.current;
        dragShouldReorderRef.current = false;
        if (!shouldReorder) return;

        const nodesToDrag = draggingNodesRef.current;
        if (nodesToDrag.size === 0) return;

        setNodes(prev => {
            const movingNodes = prev.filter(node => nodesToDrag.has(node.id));
            if (movingNodes.length === 0) return prev;

            const others = prev.filter(node => !nodesToDrag.has(node.id));
            movingNodes.sort((a, b) => {
                if (a.type === NodeType.GROUP && b.type !== NodeType.GROUP) return -1;
                if (a.type !== NodeType.GROUP && b.type === NodeType.GROUP) return 1;
                return 0;
            });

            const next = [...others, ...movingNodes];
            for (let i = 0; i < prev.length; i++) {
                if (prev[i] !== next[i]) return next;
            }
            return prev;
        });
    }, [draggingNodesRef, setNodes]);

    useEffect(() => {
        return () => {
            if (transformRafRef.current !== null) {
                window.cancelAnimationFrame(transformRafRef.current);
            }
            if (nodeDragRafRef.current !== null) {
                window.cancelAnimationFrame(nodeDragRafRef.current);
            }
        };
    }, []);

    // ========== Quick Add Node ==========
    const handleQuickAddNode = useCallback((type: NodeType) => {
        const menu = quickAddMenu;
        if (!menu) return;
        const sourceNode = nodes.find(node => node.id === menu.sourceId);
        if (sourceNode?.type === NodeType.AUDIO && type !== NodeType.TEXT_TO_VIDEO) return;
        const newNode = addNode(type, menu.worldX, menu.worldY - 200);
        setConnections(prev => [...prev, { id: generateId(), sourceId: menu.sourceId, targetId: newNode.id }]);
        setQuickAddMenu(null);
    }, [quickAddMenu, nodes, addNode, setConnections, generateId, setQuickAddMenu]);

    // ========== Workflow Handlers ==========
    const handleSaveWorkflow = useCallback((): boolean => {
        let stage = 'prepare workflow data';
        try {
            const mediaData = createWorkflowMediaSerializer(nodes, deletedNodes);
            stage = 'serialize workflow data';
            const workflowParts: BlobPart[] = ['{"nodes":'];
            workflowParts.push(...serializeJsonArrayParts(mediaData.nodes, 'nodes'));
            workflowParts.push(',"connections":');
            workflowParts.push(...serializeJsonArrayParts(connections, 'connections'));
            workflowParts.push(',"transform":');
            workflowParts.push(JSON.stringify(transform));
            workflowParts.push(',"deletedNodes":');
            workflowParts.push(...serializeJsonArrayParts(mediaData.deletedNodes, 'deletedNodes'));
            workflowParts.push(',"media":');
            workflowParts.push(...serializeJsonObjectParts(mediaData.media, 'media'));
            workflowParts.push(',"version":"1.2"}');

            stage = 'create download file';
            const blob = new Blob(workflowParts, { type: "application/json" });

            // Keep the Blob URL alive briefly so browsers can begin the download before cleanup.
            stage = 'create download URL';
            const url = URL.createObjectURL(blob);
            const link = document.createElement('a');
            link.href = url;
            link.download = `workflow-${Date.now()}.aistudio-flow`;
            link.style.display = 'none';

            stage = 'start download';
            document.body.appendChild(link);
            link.click();
            window.setTimeout(() => {
                link.remove();
                URL.revokeObjectURL(url);
            }, 1000);
            return true;
        } catch (error) {
            const detail = error instanceof Error ? error.message : String(error);
            console.error('Failed to save workflow', { stage, error, nodeCount: nodes.length, connectionCount: connections.length });
            alert(`Failed to save workflow during ${stage}: ${detail}. The canvas was not cleared.`);
            return false;
        }
    }, [nodes, connections, transform, deletedNodes]);

    const handleConfirmNew = useCallback((shouldSave: boolean) => {
        if (shouldSave && !handleSaveWorkflow()) return;
        cancelScheduledTransform();
        setDeletedNodes([]);
        setNodes([]);
        setConnections([]);
        setTransform({ x: 0, y: 0, k: 1 });
        setShowNewWorkflowDialog(false);
        setSelectedNodeIds(new Set());
        setSelectionBox(null);
    }, [cancelScheduledTransform, handleSaveWorkflow, setDeletedNodes, setNodes, setConnections, setTransform, setShowNewWorkflowDialog, setSelectedNodeIds, setSelectionBox]);

    const handleLoadWorkflow = useCallback((e: any) => {
        const file = e.target.files?.[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = (event) => {
            try {
                const data = JSON.parse(event.target?.result as string);
                if (data.nodes && data.connections) {
                    setNodes(restoreWorkflowMedia(data.nodes, data.media));
                    setConnections(data.connections);
                    // Workflows saved before history support intentionally open with an empty history.
                    setDeletedNodes(restoreWorkflowMedia(data.deletedNodes, data.media));
                    if (data.transform) {
                        cancelScheduledTransform();
                        setTransform(data.transform);
                    }
                }
            } catch (err) { console.error(err); alert("Invalid workflow file"); }
        };
        reader.readAsText(file);
        e.target.value = '';
    }, [cancelScheduledTransform, setNodes, setConnections, setDeletedNodes, setTransform]);

    // ========== Asset Import ==========
    const handleImportAsset = useCallback((e: any) => {
        const file = e.target.files?.[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = (event) => {
            const img = new Image();
            img.onload = async () => {
                const { width, height, ratio } = calculateImportDimensions(img.width, img.height);
                const src = event.target?.result as string;
                const displaySrc = await createDisplayImageSrc(src);
                const rect = containerRef.current?.getBoundingClientRect();
                if (rect) {
                    const center = screenToWorld(rect.width / 2, rect.height / 2);
                    addNode(NodeType.ORIGINAL_IMAGE, center.x - width / 2, center.y - height / 2, {
                        width, height, imageSrc: displaySrc, originalImageSrc: src, aspectRatio: `${ratio}:1`,
                        outputArtifacts: [displaySrc], outputOriginalArtifacts: [src]
                    });
                }
            };
            img.src = event.target?.result as string;
        };
        reader.readAsDataURL(file);
        e.target.value = '';
    }, [screenToWorld, addNode, containerRef]);

    const handleReplaceImage = useCallback((e: any) => {
        const file = e.target.files?.[0];
        const nodeId = nodeToReplaceRef.current;
        if (file && nodeId) {
            const reader = new FileReader();
            reader.onload = (event) => {
                const img = new Image();
                img.onload = async () => {
                    const node = nodes.find(n => n.id === nodeId);
                    if (node) {
                        const { width, height, ratio } = calculateImportDimensions(img.width, img.height);
                        const src = event.target?.result as string;
                        const displaySrc = await createDisplayImageSrc(src);
                        const currentArtifacts = node.outputArtifacts || [];
                        const currentOriginalArtifacts = node.outputOriginalArtifacts || [];
                        updateNodeData(nodeId, {
                            imageSrc: displaySrc, originalImageSrc: src, width, height,
                            aspectRatio: `${ratio}:1`,
                            outputArtifacts: [displaySrc, ...currentArtifacts],
                            outputOriginalArtifacts: [src, ...currentOriginalArtifacts],
                        });
                    }
                };
                img.src = event.target?.result as string;
            };
            reader.readAsDataURL(file);
        }
        if (replaceImageRef.current) replaceImageRef.current.value = '';
        nodeToReplaceRef.current = null;
    }, [nodes, updateNodeData, nodeToReplaceRef, replaceImageRef]);

    // ========== Drag & Drop ==========
    const handleDragOver = useCallback((e: any) => { e.preventDefault(); e.stopPropagation(); }, []);

    const handleDrop = useCallback((e: any) => {
        e.preventDefault(); e.stopPropagation();
        const files: File[] = Array.from(e.dataTransfer.files);
        if (files.length === 0) return;
        const worldPos = screenToWorld(e.clientX, e.clientY);
        files.forEach((file, index) => {
            const offsetX = index * 20; const offsetY = index * 20;
            const mediaKind = getCanvasMediaFileKind(file);
            if (mediaKind === 'image') {
                const reader = new FileReader();
                reader.onload = (event) => {
                    const src = event.target?.result as string;
                    const img = new Image();
                    img.onload = async () => {
                        const { width, height, ratio } = calculateImportDimensions(img.width, img.height);
                        const displaySrc = await createDisplayImageSrc(src);
                        addNode(NodeType.ORIGINAL_IMAGE, worldPos.x - width / 2 + offsetX, worldPos.y - height / 2 + offsetY, {
                            width, height, imageSrc: displaySrc, originalImageSrc: src, aspectRatio: `${ratio}:1`,
                            outputArtifacts: [displaySrc], outputOriginalArtifacts: [src]
                        });
                    };
                    img.src = src;
                };
                reader.readAsDataURL(file);
            } else if (mediaKind === 'video') {
                const reader = new FileReader();
                reader.onload = (event) => {
                    const src = event.target?.result as string;
                    const video = document.createElement('video');
                    video.preload = 'metadata';
                    video.onloadedmetadata = () => {
                        const { width, height, ratio } = calculateImportDimensions(video.videoWidth, video.videoHeight);
                        addNode(NodeType.TEXT_TO_VIDEO, worldPos.x - width / 2 + offsetX, worldPos.y - height / 2 + offsetY, {
                            width, height, videoSrc: src, title: file.name, aspectRatio: `${ratio}:1`, outputArtifacts: [src]
                        });
                    };
                    video.src = src;
                };
                reader.readAsDataURL(file);
            } else if (mediaKind === 'audio') {
                void addAudioNodeFromFile(file, worldPos.x - AUDIO_NODE_WIDTH / 2 + offsetX, worldPos.y - AUDIO_NODE_HEIGHT / 2 + offsetY);
            }
        });
    }, [screenToWorld, addNode, addAudioNodeFromFile]);

    // ========== Zoom ==========
    const handleZoom = useCallback((e: any) => {
        const baseTransform = transformLiveRef.current;
        const newK = snapZoomScale(parseFloat(e.target.value));
        const rect = containerRef.current?.getBoundingClientRect();
        if (!rect) return;
        const mouseX = rect.width / 2;
        const mouseY = rect.height / 2;
        const worldX = (mouseX - baseTransform.x) / baseTransform.k;
        const worldY = (mouseY - baseTransform.y) / baseTransform.k;
        scheduleTransform({ x: mouseX - worldX * newK, y: mouseY - worldY * newK, k: newK });
    }, [scheduleTransform, containerRef, snapZoomScale]);

    const handleResetZoom = useCallback(() => {
        const baseTransform = transformLiveRef.current;
        const rect = containerRef.current?.getBoundingClientRect();
        if (!rect) return;
        const mouseX = rect.width / 2;
        const mouseY = rect.height / 2;
        const worldX = (mouseX - baseTransform.x) / baseTransform.k;
        const worldY = (mouseY - baseTransform.y) / baseTransform.k;
        scheduleTransform({ x: mouseX - worldX, y: mouseY - worldY, k: 1 });
    }, [scheduleTransform, containerRef]);

    const applyWheelZoom = useCallback((e: WheelEvent) => {
        if (!e.deltaY) return;
        markInteractionActivity();
        const baseTransform = transformLiveRef.current;
        const zoomIntensity = 0.1;
        const direction = e.deltaY > 0 ? -1 : 1;
        const newK = snapZoomScale(baseTransform.k + direction * zoomIntensity);
        const rect = containerRef.current?.getBoundingClientRect();
        if (!rect) return;
        const worldX = (e.clientX - rect.left - baseTransform.x) / baseTransform.k;
        const worldY = (e.clientY - rect.top - baseTransform.y) / baseTransform.k;
        scheduleTransform({ x: (e.clientX - rect.left) - worldX * newK, y: (e.clientY - rect.top) - worldY * newK, k: newK });
    }, [scheduleTransform, containerRef, snapZoomScale, markInteractionActivity]);

    useEffect(() => {
        const onNativeWheel = (e: WheelEvent) => {
            if (e.ctrlKey || e.metaKey) {
                e.preventDefault();
                if (containerRef.current && e.target instanceof Node && containerRef.current.contains(e.target)) {
                    e.stopPropagation();
                    applyWheelZoom(e);
                }
                return;
            }

            if (!containerRef.current || !(e.target instanceof Node) || !containerRef.current.contains(e.target)) {
                return;
            }
            const target = e.target instanceof HTMLElement ? e.target : e.target.parentElement;
            if (target?.closest('button, input, textarea, select, [contenteditable="true"], [data-interactive="true"], .custom-scrollbar, .node-scroll, .node-scroll-dark')) {
                return;
            }
            if (!e.deltaY) return;

            e.preventDefault();
            e.stopPropagation();
            applyWheelZoom(e);
        };

        window.addEventListener('wheel', onNativeWheel, { passive: false, capture: true });
        return () => window.removeEventListener('wheel', onNativeWheel, { capture: true });
    }, [applyWheelZoom, containerRef]);

    const handleWheel = useCallback(() => {}, []);

    const handleNavigate = useCallback((x: number, y: number) => {
        const baseTransform = transformLiveRef.current;
        scheduleTransform({ ...baseTransform, x, y });
    }, [scheduleTransform]);

    const handleHistoryPreview = useCallback((url: string, type: 'image' | 'video') => setPreviewMedia({ url, type }), [setPreviewMedia]);

    const toggleTheme = useCallback((dark: boolean) => {
        setCanvasBg(dark ? '#0B0C0E' : '#F5F7FA');
    }, [setCanvasBg]);

    // ========== Touch Events ==========
    const handleTouchStart = useCallback((e: any) => {
        markInteractionActivity();
        const target = e.target as HTMLElement;
        if (target.closest('button, input, textarea, [contenteditable="true"], [data-interactive="true"], .node-content')) return;

        if (e.touches.length === 1) {
            const touch = e.touches[0];
            dragStartRef.current = { x: touch.clientX, y: touch.clientY };
            initialTransformRef.current = { ...transform };
            setDragMode('PAN');
        } else if (e.touches.length === 2) {
            const t1 = e.touches[0];
            const t2 = e.touches[1];
            const dist = Math.hypot(t1.clientX - t2.clientX, t1.clientY - t2.clientY);
            const centerX = (t1.clientX + t2.clientX) / 2;
            const centerY = (t1.clientY + t2.clientY) / 2;
            touchStartRef.current = { x: centerX, y: centerY, dist, centerX, centerY };
            initialTransformRef.current = { ...transform };
            setDragMode('NONE');
        }
    }, [transform, setDragMode, dragStartRef, initialTransformRef, touchStartRef, markInteractionActivity]);

    const handleTouchMove = useCallback((e: any) => {
        markInteractionActivity();
        if (e.touches.length === 1) {
            if (pendingNodeDragRef.current && dragMode === 'NONE') {
                const touch = e.touches[0];
                const pending = pendingNodeDragRef.current;
                const dx = touch.clientX - pending.clientX;
                const dy = touch.clientY - pending.clientY;
                if ((dx * dx) + (dy * dy) >= 16) {
                    pendingNodeDragRef.current = null;
                    startNodeDrag(pending.id, pending.clientX, pending.clientY, pending.selection);
                    return;
                }
            }
            if (dragMode === 'PAN') {
                const touch = e.touches[0];
                const dx = touch.clientX - dragStartRef.current.x;
                const dy = touch.clientY - dragStartRef.current.y;
                scheduleTransform({ ...initialTransformRef.current, x: initialTransformRef.current.x + dx, y: initialTransformRef.current.y + dy });
            } else if (dragMode === 'DRAG_NODE') {
                const touch = e.touches[0];
                const dx = (touch.clientX - dragStartRef.current.x) / transform.k;
                const dy = (touch.clientY - dragStartRef.current.y) / transform.k;
                scheduleNodeDrag(dx, dy);
            } else if (dragMode === 'CONNECT') {
                const touch = e.touches[0];
                setTempConnection(screenToWorld(touch.clientX, touch.clientY));
            }
        } else if (e.touches.length === 2 && touchStartRef.current) {
            const t1 = e.touches[0];
            const t2 = e.touches[1];
            const dist = Math.hypot(t1.clientX - t2.clientX, t1.clientY - t2.clientY);
            if (touchStartRef.current.dist > 0) {
                const scale = dist / touchStartRef.current.dist;
                const newK = snapZoomScale(initialTransformRef.current.k * scale);
                const rect = containerRef.current!.getBoundingClientRect();
                const cx = touchStartRef.current.centerX - rect.left;
                const cy = touchStartRef.current.centerY - rect.top;
                const worldX = (cx - initialTransformRef.current.x) / initialTransformRef.current.k;
                const worldY = (cy - initialTransformRef.current.y) / initialTransformRef.current.k;
                scheduleTransform({ x: cx - worldX * newK, y: cy - worldY * newK, k: newK });
            }
        }
    }, [dragMode, transform, screenToWorld, scheduleTransform, scheduleNodeDrag, setTempConnection, containerRef, dragStartRef, initialTransformRef, touchStartRef, nodes, snapZoomScale, markInteractionActivity]);

    const findConnectDropTarget = useCallback((worldPos: Point, sourceId: string) => {
        const sourceNode = nodes.find(n => n.id === sourceId);
        const droppedOnSource = !!(
            sourceNode &&
            worldPos.x >= sourceNode.x &&
            worldPos.x <= sourceNode.x + sourceNode.width &&
            worldPos.y >= sourceNode.y &&
            worldPos.y <= sourceNode.y + sourceNode.height
        );
        if (droppedOnSource) {
            return { targetNode: null as NodeData | null, droppedOnSource: true };
        }
        for (let i = nodes.length - 1; i >= 0; i--) {
            const n = nodes[i];
            if (n.id === sourceId) continue;
            if (n.type === NodeType.GROUP || n.type === NodeType.ORIGINAL_IMAGE || n.type === NodeType.AUDIO) continue;
            if (sourceNode?.type === NodeType.AUDIO && n.type !== NodeType.TEXT_TO_VIDEO) continue;
            if (worldPos.x >= n.x - 48 && worldPos.x <= n.x + n.width && worldPos.y >= n.y && worldPos.y <= n.y + n.height) {
                return { targetNode: n, droppedOnSource: false };
            }
        }
        return { targetNode: null as NodeData | null, droppedOnSource: false };
    }, [nodes]);

    const handleTouchEnd = useCallback((e: any) => {
        markInteractionActivity();
        pendingNodeDragRef.current = null;
        if (dragMode === 'CONNECT' && connectionStartRef.current) {
            const touch = e.changedTouches[0];
            const worldPos = screenToWorld(touch.clientX, touch.clientY);
            const { targetNode, droppedOnSource } = findConnectDropTarget(worldPos, connectionStartRef.current.nodeId);
            if (targetNode) {
                createConnection(connectionStartRef.current.nodeId, targetNode.id);
            } else if (!droppedOnSource && connectionStartRef.current.type === 'source') {
                setQuickAddMenu({
                    sourceId: connectionStartRef.current.nodeId,
                    x: touch.clientX, y: touch.clientY,
                    worldX: worldPos.x, worldY: worldPos.y
                });
            }
        }
        flushNodeDragNow();
        commitDraggedNodeReorder();
        setDragMode('NONE');
        cancelScheduledNodeDrag();
        touchStartRef.current = null;
        setTempConnection(null);
        connectionStartRef.current = null;
        setSuggestedNodes([]);
        commitSingleNodeGroupJoin();
        draggingNodesRef.current.clear();
        setDraggingNodeIds(new Set());
    }, [dragMode, screenToWorld, createConnection, findConnectDropTarget, setQuickAddMenu, setDragMode, setTempConnection, setSuggestedNodes, flushNodeDragNow, commitDraggedNodeReorder, cancelScheduledNodeDrag, commitSingleNodeGroupJoin, connectionStartRef, touchStartRef, draggingNodesRef, setDraggingNodeIds, markInteractionActivity]);

    // ========== Mouse Events ==========
    const handleMouseDown = useCallback((e: any) => {
        markInteractionActivity();
        if (contextMenu) setContextMenu(null);
        if (quickAddMenu) setQuickAddMenu(null);
        if (selectedConnectionId) setSelectedConnectionId(null);
        if (showColorPicker) setShowColorPicker(false);

        if (desktopPlatform === 'MAC' && e.button === 2 && e.target === containerRef.current) {
            setDragMode('PAN');
            dragStartRef.current = { x: e.clientX, y: e.clientY };
            initialTransformRef.current = { ...transform };
            e.preventDefault(); return;
        }

        if (e.button === 1 || (e.button === 0 && spacePressed.current)) {
            setDragMode('PAN');
            dragStartRef.current = { x: e.clientX, y: e.clientY };
            initialTransformRef.current = { ...transform };
            e.preventDefault(); return;
        }
        const isBackdropTarget = e.target === containerRef.current || (e.target instanceof HTMLElement && e.target.dataset.canvasBackdrop === 'true');
        if (isBackdropTarget && e.button === 0) {
            if (bulkConnectSourceIds) {
                setBulkConnectSourceIds(null);
                e.preventDefault();
                return;
            }
            setDragMode('SELECT');
            dragStartRef.current = { x: e.clientX, y: e.clientY };
            setSelectionBox({ x: 0, y: 0, w: 0, h: 0 });
            if (!e.shiftKey) setSelectedNodeIds(new Set());
        }
    }, [bulkConnectSourceIds, contextMenu, quickAddMenu, selectedConnectionId, showColorPicker, desktopPlatform, transform, spacePressed, setContextMenu, setQuickAddMenu, setSelectedConnectionId, setShowColorPicker, setBulkConnectSourceIds, setDragMode, setSelectionBox, setSelectedNodeIds, containerRef, dragStartRef, initialTransformRef, markInteractionActivity]);

    const handleMouseDownCapture = useCallback((e: any) => {
        if (e.button !== 1) return;
        markInteractionActivity();
        if (contextMenu) setContextMenu(null);
        if (quickAddMenu) setQuickAddMenu(null);
        if (selectedConnectionId) setSelectedConnectionId(null);
        if (showColorPicker) setShowColorPicker(false);
        setDragMode('PAN');
        dragStartRef.current = { x: e.clientX, y: e.clientY };
        initialTransformRef.current = { ...transform };
        e.preventDefault();
    }, [contextMenu, quickAddMenu, selectedConnectionId, showColorPicker, transform, setContextMenu, setQuickAddMenu, setSelectedConnectionId, setShowColorPicker, setDragMode, dragStartRef, initialTransformRef, markInteractionActivity]);

    const handleMouseMove = useCallback((e: any) => {
        if (dragMode !== 'NONE' || pendingNodeDragRef.current) {
            markInteractionActivity();
        }
        lastMousePosRef.current = { x: e.clientX, y: e.clientY };
        const worldPos = screenToWorld(e.clientX, e.clientY);
        if (dragMode !== 'NONE' && e.buttons === 0) {
            flushNodeDragNow();
            commitDraggedNodeReorder();
            commitSingleNodeGroupJoin();
            setDragMode('NONE');
            dragStartRef.current = { x: 0, y: 0 };
            cancelScheduledNodeDrag();
            draggingNodesRef.current.clear();
            dragShouldReorderRef.current = false;
            setDraggingNodeIds(new Set());
            return;
        }

        if (pendingNodeDragRef.current && dragMode === 'NONE' && (e.buttons & 1) === 1) {
            const pending = pendingNodeDragRef.current;
            const dx = e.clientX - pending.clientX;
            const dy = e.clientY - pending.clientY;
            if ((dx * dx) + (dy * dy) >= 16) {
                pendingNodeDragRef.current = null;
                startNodeDrag(pending.id, pending.clientX, pending.clientY, pending.selection);
                return;
            }
        }

        if (dragMode === 'PAN') {
            scheduleTransform({ ...initialTransformRef.current, x: initialTransformRef.current.x + (e.clientX - dragStartRef.current.x), y: initialTransformRef.current.y + (e.clientY - dragStartRef.current.y) });
        } else if (dragMode === 'DRAG_NODE') {
            const dx = (e.clientX - dragStartRef.current.x) / transform.k;
            const dy = (e.clientY - dragStartRef.current.y) / transform.k;
            scheduleNodeDrag(dx, dy);
        } else if (dragMode === 'SELECT') {
            const x = Math.min(dragStartRef.current.x, e.clientX);
            const y = Math.min(dragStartRef.current.y, e.clientY);
            const w = Math.abs(e.clientX - dragStartRef.current.x);
            const h = Math.abs(e.clientY - dragStartRef.current.y);
            const rect = containerRef.current!.getBoundingClientRect();
            setSelectionBox({ x: x - rect.left, y: y - rect.top, w, h });
            const worldStartX = (x - rect.left - transform.x) / transform.k;
            const worldStartY = (y - rect.top - transform.y) / transform.k;
            const worldWidth = w / transform.k; const worldHeight = h / transform.k;
            const newSelection = new Set<string>();
            nodes.forEach(n => { if (n.x < worldStartX + worldWidth && n.x + n.width > worldStartX && n.y < worldStartY + worldHeight && n.y + n.height > worldStartY) newSelection.add(n.id); });
            setSelectedNodeIds(newSelection);
        } else if (dragMode === 'CONNECT') {
            setTempConnection(worldPos);
            if (connectionStartRef.current?.type === 'source') {
                const sourceNode = nodes.find(n => n.id === connectionStartRef.current?.nodeId);
                const candidates = nodes.filter(n => n.id !== connectionStartRef.current?.nodeId).filter(n =>
                    n.type !== NodeType.ORIGINAL_IMAGE &&
                    n.type !== NodeType.GROUP &&
                    n.type !== NodeType.AUDIO &&
                    (sourceNode?.type !== NodeType.AUDIO || n.type === NodeType.TEXT_TO_VIDEO)
                )
                    .map(n => ({ node: n, dist: Math.sqrt(Math.pow(worldPos.x - (n.x + n.width / 2), 2) + Math.pow(worldPos.y - (n.y + n.height / 2), 2)) }))
                    .filter(item => item.dist < 500).sort((a, b) => a.dist - b.dist).slice(0, 3).map(item => item.node);
                setSuggestedNodes(candidates);
            }
        } else if (dragMode === 'RESIZE_NODE') {
            const nodeId = dragStartRef.current.nodeId;
            const node = nodes.find(n => n.id === nodeId);
            const direction = dragStartRef.current.direction || 'SE';
            if (node) {
                const dx = (e.clientX - dragStartRef.current.x) / transform.k;
                const dy = (e.clientY - dragStartRef.current.y) / transform.k;
                if (node.type === NodeType.GROUP) {
                    let newW = (dragStartRef.current.w || 0);
                    let newH = (dragStartRef.current.h || 0);
                    let newX = node.x;
                    if (direction === 'SE') { newW = Math.max(100, newW + dx); newH = Math.max(100, newH + dy); }
                    else if (direction === 'E') { newW = Math.max(100, newW + dx); }
                    else if (direction === 'W') { const potentialW = Math.max(100, (dragStartRef.current.w || 0) - dx); newW = potentialW; newX = (dragStartRef.current.initialNodeX || 0) + ((dragStartRef.current.w || 0) - newW); }
                    setNodes(prev => prev.map(n => n.id === nodeId ? { ...n, width: newW, height: newH, x: newX } : n));
                } else {
                    let ratio = 1.33;
                    if (node.aspectRatio) { const [w, h] = node.aspectRatio.split(':').map(Number); if (!isNaN(w) && !isNaN(h) && h !== 0) ratio = w / h; }
                    else if (node.type === NodeType.ORIGINAL_IMAGE) { ratio = (dragStartRef.current.w || 1) / (dragStartRef.current.h || 1); }
                    let minWidth = 150;
                    if (node.type === NodeType.AUDIO) minWidth = 320;
                    else if (node.type !== NodeType.CREATIVE_DESC) { const limit1 = ratio >= 1 ? 400 * ratio : 400; minWidth = Math.max(limit1, 400); } else minWidth = 280;
                    let newWidth = Math.max(minWidth, (dragStartRef.current.w || 0) + dx);
                    setNodes(prev => prev.map(n => n.id === nodeId ? { ...n, width: newWidth, height: newWidth / ratio } : n));
                }
            }
        }
    }, [dragMode, transform, nodes, screenToWorld, setDragMode, scheduleTransform, scheduleNodeDrag, setNodes, setSelectionBox, setSelectedNodeIds, setTempConnection, setSuggestedNodes, flushNodeDragNow, commitDraggedNodeReorder, commitSingleNodeGroupJoin, cancelScheduledNodeDrag, containerRef, dragStartRef, initialTransformRef, connectionStartRef, lastMousePosRef, draggingNodesRef, setDraggingNodeIds, markInteractionActivity]);

    const handleMouseUp = useCallback((e: any) => {
        markInteractionActivity();
        pendingNodeDragRef.current = null;
        if (dragMode === 'CONNECT' && connectionStartRef.current?.type === 'source') {
            const worldPos = screenToWorld(e.clientX, e.clientY);
            const { targetNode, droppedOnSource } = findConnectDropTarget(worldPos, connectionStartRef.current.nodeId);
            if (targetNode) {
                createConnection(connectionStartRef.current.nodeId, targetNode.id);
            } else if (!droppedOnSource) {
                setQuickAddMenu({ sourceId: connectionStartRef.current.nodeId, x: e.clientX, y: e.clientY, worldX: worldPos.x, worldY: worldPos.y });
            }
        }
        if (dragMode !== 'NONE') {
            flushNodeDragNow();
            commitDraggedNodeReorder();
            cancelScheduledNodeDrag();
            setDragMode('NONE'); setTempConnection(null); connectionStartRef.current = null;
            setSuggestedNodes([]); setSelectionBox(null); commitSingleNodeGroupJoin(); draggingNodesRef.current.clear();
            setDraggingNodeIds(new Set());
        }
    }, [dragMode, screenToWorld, createConnection, findConnectDropTarget, setQuickAddMenu, setDragMode, setTempConnection, setSuggestedNodes, setSelectionBox, flushNodeDragNow, commitDraggedNodeReorder, cancelScheduledNodeDrag, commitSingleNodeGroupJoin, connectionStartRef, draggingNodesRef, setDraggingNodeIds, markInteractionActivity]);

    // ========== Node Events ==========
    const isExcludedTarget = (target: HTMLElement) => {
        return target.closest('[data-interactive="true"]') ||
            target.closest('.absolute.top-full') ||
            target.closest('.absolute.bottom-full') ||
            target.tagName === 'INPUT' ||
            target.tagName === 'TEXTAREA' ||
            target.tagName === 'BUTTON' ||
            target.tagName === 'SELECT' ||
            target.isContentEditable ||
            target.closest('button') ||
            target.closest('input') ||
            target.closest('textarea') ||
            target.closest('[contenteditable="true"]');
    };

    const clearMenus = () => {
        if (contextMenu) setContextMenu(null);
        if (quickAddMenu) setQuickAddMenu(null);
        if (selectedConnectionId) setSelectedConnectionId(null);
        if (showColorPicker) setShowColorPicker(false);
    };

    const isValidBulkConnectTarget = useCallback((nodeId: string) => {
        if (!bulkConnectSourceIds || bulkConnectSourceIds.size === 0) return false;
        if (bulkConnectSourceIds.has(nodeId)) return false;

        const node = nodes.find(n => n.id === nodeId);
        if (!node) return false;

        if (node.type === NodeType.ORIGINAL_IMAGE || node.type === NodeType.GROUP || node.type === NodeType.AUDIO) return false;
        const hasAudioSource = Array.from(bulkConnectSourceIds).some(sourceId => nodes.find(source => source.id === sourceId)?.type === NodeType.AUDIO);
        return !hasAudioSource || node.type === NodeType.TEXT_TO_VIDEO;
    }, [bulkConnectSourceIds, nodes]);

    const updateSelectionForPointerDown = (id: string, isShift: boolean) => {
        const isAlreadySelected = selectedNodeIds.has(id);

        // Keep the same Set reference when selection does not actually change.
        if (!isShift && isAlreadySelected && selectedNodeIds.size === 1) {
            return selectedNodeIds;
        }

        if (!isShift && isAlreadySelected) {
            return selectedNodeIds;
        }

        const nextSelection = new Set(selectedNodeIds);
        if (isShift) {
            if (isAlreadySelected) {
                nextSelection.delete(id);
            } else {
                nextSelection.add(id);
            }
        } else {
            nextSelection.clear();
            nextSelection.add(id);
        }

        setSelectedNodeIds(nextSelection);
        return nextSelection;
    };

    const startNodeDrag = (id: string, clientX: number, clientY: number, selection: Set<string>) => {
        setDragMode('DRAG_NODE');
        setAlignmentGuides(null);
        dragStartRef.current = { x: clientX, y: clientY };
        const newSelection = selection;
        cancelScheduledNodeDrag();

        const nodesToDrag = new Set(newSelection);
        const primaryNode = nodes.find(n => n.id === id);
        const nodeById = new Map(nodes.map(n => [n.id, n]));
        const groupIds = Array.from(newSelection).filter(nid => nodeById.get(nid)?.type === NodeType.GROUP);

        if (groupIds.length > 0) {
            const idToIndex = new Map(nodes.map((n, i) => [n.id, i]));
            const groups = groupIds
                .map(gid => {
                    const group = nodeById.get(gid);
                    if (!group) return null;
                    return {
                        x: group.x,
                        y: group.y,
                        right: group.x + group.width,
                        bottom: group.y + group.height,
                        index: idToIndex.get(gid) ?? -1,
                    };
                })
                .filter((group): group is { x: number; y: number; right: number; bottom: number; index: number } => group !== null);

            for (const group of groups) {
                const candidates = getNodesIntersectingBounds(group.x, group.y, group.right, group.bottom);
                for (const n of candidates) {
                    if (nodesToDrag.has(n.id) || n.type === NodeType.GROUP) continue;
                    const nodeIdx = idToIndex.get(n.id) ?? -1;
                    const isInside = n.x >= group.x && n.x + n.width <= group.right &&
                        n.y >= group.y && n.y + n.height <= group.bottom;
                    if (isInside && nodeIdx > group.index) {
                        nodesToDrag.add(n.id);
                    }
                }
            }
        }
        draggingNodesRef.current = nodesToDrag;
        setDraggingNodeIds(new Set(nodesToDrag));

        const shouldReorder =
            newSelection.size > 1 ||
            groupIds.length > 0 ||
            primaryNode?.type === NodeType.GROUP;
        dragShouldReorderRef.current = shouldReorder;
        pendingSingleNodeGroupJoinRef.current =
            newSelection.size === 1 && primaryNode?.type !== NodeType.GROUP
                ? id
                : null;

        if (newSelection.size === 1) {
            const node = nodes.find(n => n.id === id);
            if (node && node.type === NodeType.GROUP && node.color) {
                setNextGroupColor(node.color);
            }
        }

        initialNodePositionsRef.current = new Map(
            nodes
                .filter(n => nodesToDrag.has(n.id))
                .map(n => [n.id, { x: n.x, y: n.y }])
        );
    };

    const handleNodeMouseDown = useCallback((e: any, id: string) => {
        markInteractionActivity();
        const target = e.target as HTMLElement;
        if (isExcludedTarget(target)) return;
        if (!target.closest('[data-drag-handle="true"]')) return;
        e.stopPropagation();
        if (bulkConnectSourceIds) {
            if (e.button === 0 && isValidBulkConnectTarget(id)) {
                createConnections(Array.from(bulkConnectSourceIds), id);
                setBulkConnectSourceIds(null);
                setSelectedNodeIds(new Set([id]));
            }
            return;
        }
        clearMenus();
        if (e.button === 0) {
            const selection = updateSelectionForPointerDown(id, e.shiftKey);
            pendingNodeDragRef.current = { id, clientX: e.clientX, clientY: e.clientY, selection };
        }
    }, [nodes, selectedNodeIds, bulkConnectSourceIds, isValidBulkConnectTarget, createConnections, contextMenu, quickAddMenu, selectedConnectionId, showColorPicker, setContextMenu, setQuickAddMenu, setSelectedConnectionId, setShowColorPicker, setBulkConnectSourceIds, setDragMode, setSelectedNodeIds, setNodes, setNextGroupColor, getNodesIntersectingBounds, dragStartRef, initialNodePositionsRef, draggingNodesRef, markInteractionActivity]);

    const handleNodeTouchStart = useCallback((e: any, id: string) => {
        markInteractionActivity();
        const target = e.target as HTMLElement;
        if (isExcludedTarget(target)) return;
        if (!target.closest('[data-drag-handle="true"]')) return;
        e.stopPropagation();
        if (bulkConnectSourceIds) {
            if (isValidBulkConnectTarget(id)) {
                createConnections(Array.from(bulkConnectSourceIds), id);
                setBulkConnectSourceIds(null);
                setSelectedNodeIds(new Set([id]));
            }
            return;
        }
        clearMenus();
        if (e.touches.length === 1) {
            const touch = e.touches[0];
            const selection = updateSelectionForPointerDown(id, false);
            pendingNodeDragRef.current = { id, clientX: touch.clientX, clientY: touch.clientY, selection };
        }
    }, [nodes, selectedNodeIds, bulkConnectSourceIds, isValidBulkConnectTarget, createConnections, contextMenu, quickAddMenu, selectedConnectionId, showColorPicker, setContextMenu, setQuickAddMenu, setSelectedConnectionId, setShowColorPicker, setBulkConnectSourceIds, setDragMode, setSelectedNodeIds, setNodes, setNextGroupColor, dragStartRef, initialNodePositionsRef, draggingNodesRef, markInteractionActivity]);

    const handleNodeTouchEnd = useCallback((e: any, id: string) => {
        if (dragMode === 'NONE') {
            const target = e.target as HTMLElement;
            const isExcluded = target.closest('[data-interactive="true"]') ||
                target.closest('.absolute.top-full') || target.closest('.absolute.bottom-full') ||
                target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'BUTTON' ||
                target.closest('button') || target.closest('input') || target.closest('textarea');
            if (!isExcluded && target.closest('[data-drag-handle="true"]')) {
                if (!selectedNodeIds.has(id)) setSelectedNodeIds(new Set([id]));
            }
        }
    }, [dragMode, selectedNodeIds, setSelectedNodeIds]);

    const handleNodeClick = useCallback((e: any, id: string) => {
        const target = e.target as HTMLElement;
        if (target.closest('[data-interactive="true"]') || target.closest('.absolute.top-full') || target.closest('.absolute.bottom-full')) return;
        // Selection is handled on pointer down to avoid redundant click-time state updates.
    }, []);

    const handleNodeContextMenu = useCallback((e: any, id: string, type: NodeType) => {
        e.stopPropagation(); e.preventDefault();
        const worldPos = screenToWorld(e.clientX, e.clientY);
        setContextMenu({ type: 'NODE', nodeId: id, nodeType: type, x: e.clientX, y: e.clientY, worldX: worldPos.x, worldY: worldPos.y });
        if (!selectedNodeIds.has(id)) setSelectedNodeIds(new Set([id]));
    }, [screenToWorld, selectedNodeIds, setContextMenu, setSelectedNodeIds]);

    const handleCanvasContextMenu = useCallback((e: any) => {
        e.preventDefault();
        if (desktopPlatform === 'MAC') return;
        const worldPos = screenToWorld(e.clientX, e.clientY);
        setContextMenu({ type: 'CANVAS', x: e.clientX, y: e.clientY, worldX: worldPos.x, worldY: worldPos.y });
    }, [desktopPlatform, screenToWorld, setContextMenu]);

    const handleCanvasDoubleClick = useCallback((e: any) => {
        if (desktopPlatform !== 'MAC') return;
        if (e.target !== containerRef.current) return;
        e.preventDefault();
        const worldPos = screenToWorld(e.clientX, e.clientY);
        setContextMenu({ type: 'CANVAS', x: e.clientX, y: e.clientY, worldX: worldPos.x, worldY: worldPos.y });
    }, [desktopPlatform, screenToWorld, setContextMenu, containerRef]);

    // ========== Connection Events ==========
    const handleResizeStart = useCallback((e: any, nodeId: string, direction: string = 'SE') => {
        e.stopPropagation(); e.preventDefault();
        const node = nodes.find(n => n.id === nodeId);
        if (!node || node.type === NodeType.AUDIO) return;
        setDragMode('RESIZE_NODE');
        dragStartRef.current = { x: e.clientX, y: e.clientY, w: node.width, h: node.height, nodeId, initialNodeX: node.x, direction };
        setSelectedNodeIds(new Set([nodeId]));
    }, [nodes, setDragMode, setSelectedNodeIds, dragStartRef]);

    const handleConnectStart = useCallback((e: any, nodeId: string, type: 'source' | 'target') => {
        e.stopPropagation(); e.preventDefault();
        connectionStartRef.current = { nodeId, type };
        setDragMode('CONNECT');
        setTempConnection(screenToWorld(e.clientX, e.clientY));
    }, [screenToWorld, setDragMode, setTempConnection, connectionStartRef]);

    const handleConnectTouchStart = useCallback((e: any, nodeId: string, type: 'source' | 'target') => {
        e.stopPropagation();
        if (e.touches.length === 1) {
            const touch = e.touches[0];
            connectionStartRef.current = { nodeId, type };
            setDragMode('CONNECT');
            setTempConnection(screenToWorld(touch.clientX, touch.clientY));
        }
    }, [screenToWorld, setDragMode, setTempConnection, connectionStartRef]);

    const handlePortMouseUp = useCallback((e: any, nodeId: string, type: 'source' | 'target') => {
        e.stopPropagation(); e.preventDefault();
        if (dragMode === 'CONNECT' && connectionStartRef.current && connectionStartRef.current.type === 'source' && type === 'target' && connectionStartRef.current.nodeId !== nodeId) {
            createConnection(connectionStartRef.current.nodeId, nodeId);
        }
    }, [dragMode, createConnection, connectionStartRef]);

    return {
        alignmentGuides,
        // Workflow
        handleSaveWorkflow, handleConfirmNew, handleLoadWorkflow,
        // Asset
        handleImportAsset, handleReplaceImage,
        // Drag & Drop
        handleDragOver, handleDrop,
        // Zoom
        handleZoom, handleResetZoom, handleWheel, handleNavigate,
        // Theme
        toggleTheme, handleHistoryPreview,
        // Touch
        handleTouchStart, handleTouchMove, handleTouchEnd,
        // Mouse
        handleMouseDownCapture, handleMouseDown, handleMouseMove, handleMouseUp, commitDraggedNodeReorder,
        // Node
        handleNodeMouseDown, handleNodeTouchStart, handleNodeTouchEnd, handleNodeClick,
        handleNodeContextMenu, handleCanvasContextMenu, handleCanvasDoubleClick,
        // Connection
        handleResizeStart, handleConnectStart, handleConnectTouchStart, handlePortMouseUp,
        // Quick Add
        handleQuickAddNode,
    };
};
