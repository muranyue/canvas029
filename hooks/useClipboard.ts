import { useState, useCallback, useEffect } from 'react';
import { NodeData, Connection, NodeType, Point } from '../types';
import { calculateImportDimensions, createDisplayImageSrc } from './useNodeOperations';
import { getCanvasMediaFileKind } from '../services/mode/video/sd2Assets';

const generateId = () => Math.random().toString(36).substr(2, 9);

const collectClipboardFiles = (clipboardData?: DataTransfer | null): File[] => {
    if (!clipboardData) return [];

    const files: File[] = [];
    const seen = new Set<string>();
    const append = (file: File | null) => {
        if (!file) return;
        const key = `${file.name}|${file.type}|${file.size}|${file.lastModified}`;
        if (seen.has(key)) return;
        seen.add(key);
        files.push(file);
    };

    Array.from(clipboardData.files || []).forEach(append);
    Array.from(clipboardData.items || []).forEach((item) => {
        if (item.kind === 'file') append(item.getAsFile());
    });
    return files;
};

interface UseClipboardProps {
    nodes: NodeData[];
    setNodes: React.Dispatch<React.SetStateAction<NodeData[]>>;
    connections: Connection[];
    setConnections: React.Dispatch<React.SetStateAction<Connection[]>>;
    selectedNodeIds: Set<string>;
    setSelectedNodeIds: React.Dispatch<React.SetStateAction<Set<string>>>;
    screenToWorld: (x: number, y: number) => { x: number, y: number };
    addNode: (type: NodeType, x?: number, y?: number, dataOverride?: Partial<NodeData>) => NodeData;
    addAudioNodeFromFile: (file: File, x?: number, y?: number) => Promise<NodeData | null>;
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
    addAudioNodeFromFile,
    lastMousePosRef,
}: UseClipboardProps) => {
    const [internalClipboard, setInternalClipboard] = useState<{ nodes: NodeData[], connections: Connection[] } | null>(null);

    const performCopy = useCallback(() => {
        if (selectedNodeIds.size === 0) return;
        
        const selectedNodes = nodes.filter(n => selectedNodeIds.has(n.id)).map(node => {
            return {
                ...node,
                outputArtifacts: node.outputArtifacts ? [...node.outputArtifacts] : undefined,
                outputOriginalArtifacts: node.outputOriginalArtifacts ? [...node.outputOriginalArtifacts] : undefined,
                isLoading: false,
                isUploadingAsset: false,
                isUploadingAudio: false,
                audioUploadError: undefined,
            };
        });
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
                isUploadingAsset: false,
                isUploadingAudio: false,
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

    // Handle system paste (images/videos/audio from clipboard)
    const handlePaste = useCallback(async (e: ClipboardEvent) => {
        const activeElement = document.activeElement;
        const isInputFocused = activeElement instanceof HTMLInputElement || 
                              activeElement instanceof HTMLTextAreaElement || 
                              (activeElement as HTMLElement)?.isContentEditable;
        if (isInputFocused) return;

        const files = collectClipboardFiles(e.clipboardData);
        let hasSystemMedia = false;
        const mousePos = lastMousePosRef.current;
        const worldPos = screenToWorld(mousePos.x, mousePos.y);

        if (files.length > 0) {
            for (let i = 0; i < files.length; i++) {
                const file = files[i];
                const mediaKind = getCanvasMediaFileKind(file);
                const offsetX = i * 20;
                const offsetY = i * 20;

                if (mediaKind === 'image') {
                    hasSystemMedia = true;
                    const reader = new FileReader();
                    reader.onload = (event) => {
                        const img = new Image();
                        img.onload = async () => {
                            const { width, height, ratio } = calculateImportDimensions(img.width, img.height);
                            const src = event.target?.result as string;
                            const displaySrc = await createDisplayImageSrc(src);
                            addNode(NodeType.ORIGINAL_IMAGE, worldPos.x + offsetX, worldPos.y + offsetY, {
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
                } else if (mediaKind === 'video') {
                    hasSystemMedia = true;
                    const reader = new FileReader();
                    reader.onload = (event) => {
                        const src = event.target?.result as string;
                        const video = document.createElement('video');
                        video.preload = 'metadata';
                        video.onloadedmetadata = () => {
                            const { width, height, ratio } = calculateImportDimensions(video.videoWidth, video.videoHeight);
                            addNode(NodeType.TEXT_TO_VIDEO, worldPos.x + offsetX, worldPos.y + offsetY, {
                                width, height, videoSrc: src, title: file.name, aspectRatio: `${ratio}:1`, outputArtifacts: [src]
                            });
                        };
                        video.src = src;
                    };
                    reader.readAsDataURL(file);
                } else if (mediaKind === 'audio') {
                    hasSystemMedia = true;
                    void addAudioNodeFromFile(file, worldPos.x + offsetX, worldPos.y + offsetY);
                }
            }
        }
        if (hasSystemMedia) {
            e.preventDefault();
        } else if (internalClipboard) {
            e.preventDefault();
            performPaste(worldPos);
        }
    }, [screenToWorld, internalClipboard, performPaste, addNode, addAudioNodeFromFile, lastMousePosRef]);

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
