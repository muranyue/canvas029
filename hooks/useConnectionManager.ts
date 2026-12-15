import { useCallback, useMemo, useRef } from 'react';
import { NodeData, Connection, NodeInputMedia, NodeType } from '../types';

const EMPTY_ARRAY: NodeInputMedia[] = [];
type InputEntry = NodeInputMedia;

const generateId = () => Math.random().toString(36).substr(2, 9);
const getPrimaryConnectedMedia = (node: NodeData): InputEntry | null => {
    // Downstream connections should only consume one "main" media item per node.
    // For images we prefer the original-resolution source of the current primary image.
    const title = node.title || node.audioFileName || undefined;
    if (node.type === NodeType.AUDIO) {
        const hasCachedPublicUrl = /^https?:\/\//i.test(node.audioSrc || '');
        if (!node.audioFile && !hasCachedPublicUrl) return null;
        return {
            src: hasCachedPublicUrl ? node.audioSrc! : `local-audio://${node.id}`,
            isVideo: false,
            isAudio: true,
            title,
            sourceNodeId: node.id,
            audioFile: node.audioFile,
            audioUrlExpiresAt: node.audioUrlExpiresAt,
        };
    }
    const src = node.audioSrc || node.videoSrc || node.originalImageSrc || node.imageSrc;
    if (!src) return null;
    return { src, isVideo: !!node.videoSrc, isAudio: !!node.audioSrc, title, sourceNodeId: node.id };
};

export const canConnectNodes = (source: NodeData | undefined, target: NodeData | undefined): boolean => {
    if (!source || !target || source.id === target.id) return false;
    if (target.type === NodeType.ORIGINAL_IMAGE || target.type === NodeType.GROUP || target.type === NodeType.AUDIO) return false;
    if (source.type === NodeType.AUDIO) return target.type === NodeType.TEXT_TO_VIDEO;
    return true;
};

interface UseConnectionManagerProps {
    nodes: NodeData[];
    connections: Connection[];
    setConnections: React.Dispatch<React.SetStateAction<Connection[]>>;
    setDragMode: React.Dispatch<React.SetStateAction<any>>;
    setTempConnection: React.Dispatch<React.SetStateAction<any>>;
    setSuggestedNodes: React.Dispatch<React.SetStateAction<NodeData[]>>;
    setSelectedConnectionId: React.Dispatch<React.SetStateAction<string | null>>;
}

export const useConnectionManager = ({
    nodes,
    connections,
    setConnections,
    setDragMode,
    setTempConnection,
    setSuggestedNodes,
    setSelectedConnectionId,
}: UseConnectionManagerProps) => {
    const nodesRef = useRef(nodes);
    nodesRef.current = nodes;

    const sourceMediaById = useMemo(() => {
        const map = new Map<string, InputEntry>();
        for (const node of nodes) {
            const primaryMedia = getPrimaryConnectedMedia(node);
            if (!primaryMedia) continue;
            map.set(node.id, primaryMedia);
        }
        return map;
    }, [nodes]);

    const previousInputsMapRef = useRef<Record<string, InputEntry[]>>({});

    const isSameInputList = (a: InputEntry[] | undefined, b: InputEntry[]): boolean => {
        if (!a || a.length !== b.length) return false;
        for (let i = 0; i < b.length; i++) {
            if (a[i].src !== b[i].src ||
                a[i].isVideo !== b[i].isVideo ||
                a[i].isAudio !== b[i].isAudio ||
                a[i].title !== b[i].title ||
                a[i].connectionId !== b[i].connectionId ||
                a[i].sourceNodeId !== b[i].sourceNodeId ||
                a[i].audioFile !== b[i].audioFile ||
                a[i].audioUrlExpiresAt !== b[i].audioUrlExpiresAt) {
                return false;
            }
        }
        return true;
    };

    // Build once per source-media/connections change while preserving stable array references
    // for unchanged target nodes.
    const inputsMap = useMemo(() => {
        const nextMap: Record<string, InputEntry[]> = {};
        const prevMap = previousInputsMapRef.current;

        for (const conn of connections) {
            const source = sourceMediaById.get(conn.sourceId);
            if (!source) continue;
            const targetList = nextMap[conn.targetId] || (nextMap[conn.targetId] = []);
            targetList.push({
                src: source.src,
                isVideo: source.isVideo,
                isAudio: source.isAudio,
                title: source.title,
                connectionId: conn.id,
                sourceNodeId: source.sourceNodeId,
                audioFile: source.audioFile,
                audioUrlExpiresAt: source.audioUrlExpiresAt,
            });
        }

        const stableMap: Record<string, InputEntry[]> = {};
        for (const targetId of Object.keys(nextMap)) {
            const nextList = nextMap[targetId];
            const prevList = prevMap[targetId];
            stableMap[targetId] = isSameInputList(prevList, nextList) ? prevList : nextList;
        }

        previousInputsMapRef.current = stableMap;
        return stableMap;
    }, [connections, sourceMediaById]);

    const getInputImages = useCallback((nodeId: string) => {
        return inputsMap[nodeId] || EMPTY_ARRAY;
    }, [inputsMap]);

    const createConnection = useCallback((sourceId: string, targetId: string) => {
        const currentNodes = nodesRef.current;
        const source = currentNodes.find(node => node.id === sourceId);
        const target = currentNodes.find(node => node.id === targetId);
        if (!canConnectNodes(source, target)) return;

        setConnections(prev => {
            if (prev.some(c => c.sourceId === sourceId && c.targetId === targetId)) {
                return prev;
            }
            return [...prev, { id: generateId(), sourceId, targetId }];
        });
        setDragMode('NONE');
        setTempConnection(null);
        setSuggestedNodes([]);
    }, [setConnections, setDragMode, setTempConnection, setSuggestedNodes]);

    const createConnections = useCallback((sourceIds: string[], targetId: string) => {
        const currentNodes = nodesRef.current;
        const target = currentNodes.find(node => node.id === targetId);
        const normalizedSourceIds = Array.from(
            new Set(
                (sourceIds || [])
                    .map(id => String(id || '').trim())
                    .filter(id => !!id && id !== targetId)
                    .filter(id => canConnectNodes(currentNodes.find(node => node.id === id), target))
            )
        );

        if (normalizedSourceIds.length === 0) {
            setDragMode('NONE');
            setTempConnection(null);
            setSuggestedNodes([]);
            return;
        }

        setConnections(prev => {
            const existingPairs = new Set(prev.map(conn => `${conn.sourceId}::${conn.targetId}`));
            const additions = normalizedSourceIds
                .filter(sourceId => !existingPairs.has(`${sourceId}::${targetId}`))
                .map(sourceId => ({ id: generateId(), sourceId, targetId }));

            if (additions.length === 0) {
                return prev;
            }

            return [...prev, ...additions];
        });

        setDragMode('NONE');
        setTempConnection(null);
        setSuggestedNodes([]);
    }, [setConnections, setDragMode, setTempConnection, setSuggestedNodes]);

    const removeConnection = useCallback((id: string) => {
        setConnections(prev => prev.filter(c => c.id !== id));
        setSelectedConnectionId(null);
    }, [setConnections, setSelectedConnectionId]);

    return {
        inputsMap,
        getInputImages,
        createConnection,
        createConnections,
        removeConnection,
    };
};
