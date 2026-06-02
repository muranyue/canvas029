import { useState, useCallback, useEffect } from 'react';
import { NodeData, Connection, NodeType, Point } from '../types';
import { calculateImportDimensions, createDisplayImageSrc } from './useNodeOperations';

const generateId = () => Math.random().toString(36).substr(2, 9);

interface UseClipboardProps {
    nodes: NodeData[];
    setNodes: React.Dispatch<React.SetStateAction<NodeData[]>>;
    connections: Connection[];
    setConnections: React.Dispatch<React.SetStateAction<Connection[]>>;
    selectedNodeIds: Set<string>;
    setSelectedNodeIds: React.Dispatch<React.SetStateAction<Set<string>>>;
    screenToWorld: (x: number, y: number) => { x: number, y: number };
    addNode: (type: NodeType, x?: number, y?: number, dataOverride?: Partial<NodeData>) => NodeData;
    lastMousePosRef: React.MutableRefObject<Point>;
}

export const useClipboard = ({
    nodes,
    setNodes,
    connections,
    setConnections,
    selectedNodeIds,
    setSelectedNodeIds,
    screenToWorld,
    addNode,
    lastMousePosRef,
}: UseClipboardProps) => {
    const [internalClipboard, setInternalClipboard] = useState<{ nodes: NodeData[], connections: Connection[] } | null>(null);

    const performCopy = useCallback(() => {
        if (selectedNodeIds.size === 0) return;
        
        const selectedNodes = nodes.filter(n => selectedNodeIds.has(n.id));
        const selectedConnections = connections.filter(c => selectedNodeIds.has(c.targetId));
        
        setInternalClipboard({ nodes: selectedNodes, connections: selectedConnections });
    }, [nodes, connections, selectedNodeIds]);

    const performPaste = useCallback((targetPos: Point) => {
        if (!internalClipboard || internalClipboard.nodes.length === 0) return;

        const { nodes: clipboardNodes, connections: clipboardConnections } = internalClipboard;
        
        let minX = Infinity, minY = Infinity;
        clipboardNodes.forEach(n => {
            if (n.x < minX) minX = n.x;
            if (n.y < minY) minY = n.y;
        });

        const idMap = new Map<string, string>();
        const newNodes: NodeData[] = [];

        clipboardNodes.forEach(node => {
            const newId = generateId();
            idMap.set(node.id, newId);
            const offsetX = node.x - minX;
            const offsetY = node.y - minY;
            newNodes.push({
                ...node,
                id: newId,
                x: targetPos.x + offsetX,
                y: targetPos.y + offsetY,
                title: node.title.endsWith('(Copy)') ? node.title : `${node.title} (Copy)`,
                isLoading: false,
            });
        });

        const existingNodeIds = new Set(nodes.map(node => node.id));
        const newConnections: Connection[] = clipboardConnections.flatMap(c => {
            const targetId = idMap.get(c.targetId);
            if (!targetId) return [];

            const sourceId = idMap.get(c.sourceId) ?? c.sourceId;
            if (!idMap.has(c.sourceId) && !existingNodeIds.has(sourceId)) {
                return [];
            }

            return [{
                id: generateId(),
                sourceId,
                targetId,
            }];
        });

        setNodes(prev => [...prev, ...newNodes]);
        setConnections(prev => [...prev, ...newConnections]);
        setSelectedNodeIds(new Set(newNodes.map(n => n.id)));
    }, [internalClipboard, nodes, setNodes, setConnections, setSelectedNodeIds]);

    const copyImageToClipboard = useCallback(async (nodeId: string) => {
        const node = nodes.find(n => n.id === nodeId);
        const source = node?.originalImageSrc || node?.imageSrc;
        if (source) {
            try {
                const res = await fetch(source);
                const blob = await res.blob();
                await navigator.clipboard.write([new ClipboardItem({ [blob.type]: blob as Blob })]);
                alert("Image copied to clipboard");
            } catch (e) { 
                console.error(e); 
                alert("Failed to copy image"); 
            }
        }
    }, [nodes]);

    // Handle system paste (images/videos from clipboard)
    const handlePaste = useCallback(async (e: ClipboardEvent) => {
        const activeElement = document.activeElement;
        const isInputFocused = activeElement instanceof HTMLInputElement || 
                              activeElement instanceof HTMLTextAreaElement || 
                              (activeElement as HTMLElement)?.isContentEditable;
        if (isInputFocused) return;

        const items = e.clipboardData?.items;
        let hasSystemMedia = false;
        const mousePos = lastMousePosRef.current;
        const worldPos = screenToWorld(mousePos.x, mousePos.y);

        if (items) {
            for (let i = 0; i < items.length; i++) {
                const item = items[i] as DataTransferItem;
                if (item.type.indexOf('image') !== -1) {
                    hasSystemMedia = true;
                    const file = item.getAsFile();
                    if (file) {
                        const reader = new FileReader();
                        reader.onload = (event) => {
                            const img = new Image();
                            img.onload = async () => {
                                const { width, height, ratio } = calculateImportDimensions(img.width, img.height);
                                const src = event.target?.result as string;
                                const displaySrc = await createDisplayImageSrc(src);
                                addNode(NodeType.ORIGINAL_IMAGE, worldPos.x, worldPos.y, {
                                    width,
                                    height,
                                    imageSrc: displaySrc,
                                    originalImageSrc: src,
                                    aspectRatio: `${ratio}:1`,
                                    outputArtifacts: [displaySrc],
                                    outputOriginalArtifacts: [src],
                                });
                            };
                            img.src = event.target?.result as string;
                        };
                        reader.readAsDataURL(file);
                    }
                } else if (item.type.indexOf('video') !== -1) {
                    hasSystemMedia = true;
                    const file = item.getAsFile();
                    if (file) {
                        const reader = new FileReader();
                        reader.onload = (event) => {
                            const src = event.target?.result as string;
                            const video = document.createElement('video');
                            video.preload = 'metadata';
                            video.onloadedmetadata = () => {
                                const { width, height, ratio } = calculateImportDimensions(video.videoWidth, video.videoHeight);
                                addNode(NodeType.TEXT_TO_VIDEO, worldPos.x, worldPos.y, {
                                    width, height, videoSrc: src, title: file.name, aspectRatio: `${ratio}:1`, outputArtifacts: [src]
                                });
                            };
                            video.src = src;
                        };
                        reader.readAsDataURL(file);
                    }
                }
            }
        }
        if (!hasSystemMedia && internalClipboard) performPaste(worldPos);
    }, [screenToWorld, internalClipboard, performPaste, addNode, lastMousePosRef]);

    // Register paste event listener
    useEffect(() => {
        document.addEventListener('paste', handlePaste);
        return () => document.removeEventListener('paste', handlePaste);
    }, [handlePaste]);

    return {
        internalClipboard,
        performCopy,
        performPaste,
        copyImageToClipboard,
    };
};
