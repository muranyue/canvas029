import { useCallback, useRef } from 'react';
import { NodeData, Connection, NodeInputMedia, NodeType } from '../types';
import { backgroundTaskManager } from '../services/backgroundTaskManager';
import { formatErrorMessage } from '../services/mediaUtils';
import { extractAudioWaveform } from '../services/audioWaveform';
import { isTemporaryAudioUrlUsable, uploadAudioToTmpFiles } from '../services/tmpFilesAudio';
import { isSupportedCanvasAudioFile, uploadImageSourceToImgbb } from '../services/mode/video/sd2Assets';
import {
    isPublicHttps443MediaUrl,
    isSignedUrlExpiredByQuery,
    isTemporaryHostedUrl,
    probeRemoteMediaUrl,
} from '../services/mediaFreshness';
import { findNonOverlappingPosition } from '../services/canvasLayout';
import { emitNodeSpawnRipple } from '../components/NodeSpawnRippleLayer';

export { createDisplayImageSrc } from '../services/mediaUtils';

const DEFAULT_NODE_WIDTH = 320;
const DEFAULT_NODE_HEIGHT = 240;
export const AUDIO_NODE_WIDTH = 400;
export const AUDIO_NODE_HEIGHT = 225;

const generateId = () => Math.random().toString(36).substr(2, 9);

// Helper for resizing imported media constraints
export const calculateImportDimensions = (naturalWidth: number, naturalHeight: number) => {
    const ratio = naturalWidth / naturalHeight;
    const maxSide = 750;
    let width = naturalWidth;
    let height = naturalHeight;

    if (width > height) {
        if (width > maxSide) {
            width = maxSide;
            height = width / ratio;
        }
    } else {
        if (height > maxSide) {
            height = maxSide;
            width = height * ratio;
        }
    }
    return { width, height, ratio };
};

interface UseNodeOperationsProps {
    projectId: string;
    nodes: NodeData[];
    setNodes: React.Dispatch<React.SetStateAction<NodeData[]>>;
    connections: Connection[];
    setConnections: React.Dispatch<React.SetStateAction<Connection[]>>;
    deletedNodes: NodeData[];
    setDeletedNodes: React.Dispatch<React.SetStateAction<NodeData[]>>;
    selectedNodeIds: Set<string>;
    setSelectedNodeIds: React.Dispatch<React.SetStateAction<Set<string>>>;
    updateNodeData: (id: string, updates: Partial<NodeData>) => void;
    markInteractionActivity: () => void;
    screenToWorld: (x: number, y: number) => { x: number, y: number };
    getInputImages: (nodeId: string) => NodeInputMedia[];
    containerRef: React.RefObject<HTMLDivElement>;
}

export const useNodeOperations = ({
    projectId,
    nodes,
    setNodes,
    connections,
    setConnections,
    deletedNodes,
    setDeletedNodes,
    selectedNodeIds,
    setSelectedNodeIds,
    updateNodeData,
    markInteractionActivity,
    screenToWorld,
    getInputImages,
    containerRef,
}: UseNodeOperationsProps) => {
    const selectNodeRafRef = useRef<number | null>(null);
    const nodesRef = useRef(nodes);
    nodesRef.current = nodes;

    const addNode = useCallback((
        type: NodeType,
        x?: number,
        y?: number,
        dataOverride?: Partial<NodeData>,
        options?: { allowOverlap?: boolean }
    ) => {
        markInteractionActivity();

        if (selectNodeRafRef.current !== null) {
            window.cancelAnimationFrame(selectNodeRafRef.current);
            selectNodeRafRef.current = null;
        }

        if (x === undefined || y === undefined) {
            if (containerRef.current) {
                const rect = containerRef.current.getBoundingClientRect();
                const center = screenToWorld(rect.width / 2, rect.height / 2);
                const centeredWidth = type === NodeType.AUDIO ? AUDIO_NODE_WIDTH : DEFAULT_NODE_WIDTH;
                const centeredHeight = type === NodeType.AUDIO ? AUDIO_NODE_HEIGHT : DEFAULT_NODE_HEIGHT;
                x = center.x - centeredWidth / 2;
                y = center.y - centeredHeight / 2;
            } else {
                x = 0; y = 0;
            }
        }

        let w = dataOverride?.width || DEFAULT_NODE_WIDTH;
        let h = dataOverride?.height || DEFAULT_NODE_HEIGHT;

        if (type === NodeType.ORIGINAL_IMAGE) {
            h = dataOverride?.height || 240;
        } else if (type === NodeType.AUDIO) {
            w = AUDIO_NODE_WIDTH;
            h = AUDIO_NODE_HEIGHT;
        } else if (type === NodeType.TEXT_TO_VIDEO) {
            if (!dataOverride?.width) w = 400 * (16/9); 
            if (!dataOverride?.height) h = 400;
        } else if (type === NodeType.TEXT_TO_IMAGE) {
            if (!dataOverride?.width) w = 400;
            if (!dataOverride?.height) h = 400;
        }
        
        const placed = findNonOverlappingPosition(
            nodesRef.current,
            { x, y, width: w, height: h, type },
            { allowOverlap: options?.allowOverlap },
        );

        const fallbackDisplayImage = dataOverride?.imageSrc || dataOverride?.originalImageSrc;
        const fallbackOriginalImage = dataOverride?.originalImageSrc || dataOverride?.imageSrc;

        const newNode: NodeData = {
            id: generateId(),
            type,
            x: placed.x,
            y: placed.y,
            width: w,
            height: h, 
            title: dataOverride?.title || (type === NodeType.TEXT_TO_IMAGE ? 'Text to Image' :
                   type === NodeType.TEXT_TO_VIDEO ? 'Text to Video' :
                   type === NodeType.AUDIO ? 'Audio' :
                   type === NodeType.CREATIVE_DESC ? 'Creative Description' : `Original Image_${Date.now()}`),
            aspectRatio: type === NodeType.AUDIO ? '16:9' : (dataOverride?.aspectRatio || (type === NodeType.TEXT_TO_VIDEO ? '16:9' : '1:1')),
            model: dataOverride?.model || (type === NodeType.TEXT_TO_IMAGE ? 'BananaPro' : 
                   type === NodeType.TEXT_TO_VIDEO ? 'SD 2.5' : 'IMAGE'),
            resolution: dataOverride?.resolution || (type === NodeType.TEXT_TO_VIDEO ? '720p' : '1k'),
            quality: dataOverride?.quality || (dataOverride?.model && dataOverride.model.startsWith('GPT Image ') ? 'medium' : undefined),
            size: dataOverride?.size,
            duration: dataOverride?.duration || (type === NodeType.TEXT_TO_VIDEO ? '5s' : undefined),
            count: 1,
            prompt: dataOverride?.prompt || '',
            imageSrc: fallbackDisplayImage,
            originalImageSrc: fallbackOriginalImage,
            videoSrc: dataOverride?.videoSrc,
            audioSrc: dataOverride?.audioSrc,
            audioFile: dataOverride?.audioFile,
            audioFileName: dataOverride?.audioFileName,
            audioWaveform: dataOverride?.audioWaveform,
            audioUrlExpiresAt: dataOverride?.audioUrlExpiresAt,
            audioAssetId: dataOverride?.audioAssetId,
            audioUploadError: dataOverride?.audioUploadError,
            isUploadingAudio: dataOverride?.isUploadingAudio,
            outputArtifacts: dataOverride?.outputArtifacts || (fallbackDisplayImage || dataOverride?.videoSrc ? [fallbackDisplayImage || dataOverride.videoSrc!] : []),
            outputOriginalArtifacts: dataOverride?.outputOriginalArtifacts || (fallbackOriginalImage ? [fallbackOriginalImage] : undefined),
        };
        
        nodesRef.current = [...nodesRef.current, newNode];
        setNodes(prev => [...prev, newNode]);
        if (type !== NodeType.GROUP) {
            emitNodeSpawnRipple({
                x: newNode.x,
                y: newNode.y,
                width: newNode.width,
                height: newNode.height,
            });
        }
        selectNodeRafRef.current = window.requestAnimationFrame(() => {
            selectNodeRafRef.current = null;
            setSelectedNodeIds(new Set([newNode.id]));
        });
        return newNode;
    }, [containerRef, markInteractionActivity, screenToWorld, setNodes, setSelectedNodeIds]);

    const addAudioNodeFromFile = useCallback(async (
        file: File,
        x?: number,
        y?: number,
        options?: { allowOverlap?: boolean }
    ): Promise<NodeData | null> => {
        if (!isSupportedCanvasAudioFile(file)) return null;

        const node = addNode(NodeType.AUDIO, x, y, {
            audioSrc: undefined,
            audioFile: file,
            audioFileName: file.name,
            audioWaveform: undefined,
            title: file.name.replace(/\.[^.]+$/, '') || file.name,
            audioUrlExpiresAt: undefined,
            isUploadingAudio: false,
            audioUploadError: undefined,
        }, options);

        void extractAudioWaveform(file)
            .then(audioWaveform => updateNodeData(node.id, { audioWaveform }))
            .catch(() => undefined);

        return node;
    }, [addNode, updateNodeData]);

    const deleteNode = useCallback((id: string) => {
        backgroundTaskManager.cancelNodeTask(projectId, id);
        const node = nodesRef.current.find(n => n.id === id);
        if (node && (node.imageSrc || node.originalImageSrc || node.videoSrc || node.audioSrc || node.audioFile)) {
            setDeletedNodes(prev => [...prev, node]);
        }
        setNodes(prev => prev.filter(n => n.id !== id));
        setConnections(prev => prev.filter(c => c.sourceId !== id && c.targetId !== id));
    }, [projectId, setNodes, setConnections, setDeletedNodes]);

    const prepareVideoInputs = useCallback(async (inputs: NodeInputMedia[]): Promise<NodeInputMedia[]> => {
        const uploadAudioByBlob = new Map<Blob, Promise<{ url: string; expiresAt: number }>>();
        const uploadImageBySource = new Map<string, Promise<string>>();
        const uploadVideoByKey = new Map<string, Promise<{ url: string; expiresAt: number }>>();

        const inferExtFromMime = (mime: string, kind: 'audio' | 'video'): string => {
            const lower = String(mime || '').toLowerCase();
            if (kind === 'video') {
                if (lower.includes('webm')) return 'webm';
                if (lower.includes('quicktime') || lower.includes('mov')) return 'mov';
                if (lower.includes('matroska') || lower.includes('mkv')) return 'mkv';
                return 'mp4';
            }
            if (lower.includes('wav')) return 'wav';
            if (lower.includes('flac')) return 'flac';
            if (lower.includes('ogg')) return 'ogg';
            if (lower.includes('aac')) return 'aac';
            if (lower.includes('mp4') || lower.includes('m4a')) return 'm4a';
            return 'mp3';
        };

        const fetchUrlAsFile = async (
            sourceUrl: string,
            kind: 'audio' | 'video',
            fallbackBaseName: string,
            useVideoProxy = false
        ): Promise<File> => {
            const target = useVideoProxy && /^https?:\/\//i.test(sourceUrl)
                ? `/__video_proxy?url=${encodeURIComponent(sourceUrl)}`
                : sourceUrl;
            const response = await fetch(target);
            if (!response.ok) {
                throw new Error(`Failed to read ${kind} source (${response.status}).`);
            }
            const blob = await response.blob();
            const fallbackMime = kind === 'video' ? 'video/mp4' : 'audio/mpeg';
            const mime = blob.type || fallbackMime;
            const ext = inferExtFromMime(mime, kind);
            const hasExt = /\.[a-z0-9]{2,5}$/i.test(fallbackBaseName);
            const fileName = hasExt ? fallbackBaseName : `${fallbackBaseName}.${ext}`;
            return new File([blob], fileName, { type: mime });
        };

        const findLocalImageFallback = (sourceNode: NodeData | undefined, excludeUrl: string): string | null => {
            if (!sourceNode) return null;
            const isLocalImage = (candidate?: string): candidate is string =>
                !!candidate && (candidate.startsWith('data:image/') || candidate.startsWith('blob:'));

            if (isLocalImage(sourceNode.imageSrc)) return sourceNode.imageSrc;

            const artifactLists = [sourceNode.outputOriginalArtifacts, sourceNode.outputArtifacts];
            for (const list of artifactLists) {
                if (!Array.isArray(list)) continue;
                const found = list.find((item) => isLocalImage(item));
                if (found) return found;
            }

            if (sourceNode.imageSrc && sourceNode.imageSrc !== excludeUrl && /^https?:\/\//i.test(sourceNode.imageSrc)) {
                return sourceNode.imageSrc;
            }
            return null;
        };

        const findLocalVideoFallback = (sourceNode: NodeData | undefined): string | null => {
            if (!sourceNode) return null;
            const isLocalVideo = (candidate?: string): candidate is string =>
                !!candidate && (candidate.startsWith('data:video/') || candidate.startsWith('blob:'));

            if (isLocalVideo(sourceNode.videoSrc)) return sourceNode.videoSrc;

            const artifactLists = [sourceNode.outputOriginalArtifacts, sourceNode.outputArtifacts];
            for (const list of artifactLists) {
                if (!Array.isArray(list)) continue;
                const found = list.find((item) => isLocalVideo(item));
                if (found) return found;
            }
            return null;
        };

        return await Promise.all(inputs.map(async (input) => {
            const sourceNode = input.sourceNodeId
                ? nodesRef.current.find(candidate => candidate.id === input.sourceNodeId)
                : undefined;

            // 1. Audio: validate timestamp + live reachability; silently re-upload from local file if expired/dead
            if (input.isAudio) {
                const cachedUrl = sourceNode?.audioSrc || (/^https?:\/\//i.test(input.src) ? input.src : undefined);
                const cachedExpiresAt = sourceNode?.audioUrlExpiresAt ?? input.audioUrlExpiresAt;
                let cachedUrlAlive = false;

                if (isTemporaryAudioUrlUsable(cachedUrl, cachedExpiresAt)) {
                    const probe = await probeRemoteMediaUrl(cachedUrl, 'audio');
                    cachedUrlAlive = probe.alive || (!probe.definitive && !isTemporaryHostedUrl(cachedUrl));
                }

                if (cachedUrlAlive && cachedUrl) {
                    return { ...input, src: cachedUrl, audioUrlExpiresAt: cachedExpiresAt };
                }

                let localBlob: File | Blob | undefined = sourceNode?.audioFile || input.audioFile;
                if (!(localBlob instanceof Blob)) {
                    const inlineAudio = sourceNode?.audioSrc && (sourceNode.audioSrc.startsWith('data:audio/') || sourceNode.audioSrc.startsWith('blob:'))
                        ? sourceNode.audioSrc
                        : (input.src.startsWith('data:audio/') || input.src.startsWith('blob:') ? input.src : undefined);
                    if (inlineAudio) {
                        localBlob = await fetchUrlAsFile(inlineAudio, 'audio', sourceNode?.audioFileName || input.title || 'audio');
                    }
                }

                if (!(localBlob instanceof Blob)) {
                    throw new Error('The connected audio file is unavailable. Please select the audio file again.');
                }

                if (sourceNode) {
                    updateNodeData(sourceNode.id, {
                        isUploadingAudio: true,
                        audioUploadError: undefined,
                    });
                }

                const fallbackAudioName = sourceNode?.audioFileName || input.title || 'audio.mp3';
                let uploadPromise = uploadAudioByBlob.get(localBlob);
                if (!uploadPromise) {
                    uploadPromise = uploadAudioToTmpFiles(localBlob, fallbackAudioName)
                        .then(({ url, expiresAt }) => ({ url, expiresAt }));
                    uploadAudioByBlob.set(localBlob, uploadPromise);
                }

                try {
                    const uploaded = await uploadPromise;
                    if (sourceNode) {
                        updateNodeData(sourceNode.id, {
                            audioSrc: uploaded.url,
                            audioUrlExpiresAt: uploaded.expiresAt,
                            isUploadingAudio: false,
                            audioUploadError: undefined,
                        });
                    }
                    return {
                        ...input,
                        src: uploaded.url,
                        audioFile: localBlob instanceof File ? localBlob : input.audioFile,
                        audioUrlExpiresAt: uploaded.expiresAt,
                    };
                } catch (error) {
                    if (sourceNode) {
                        updateNodeData(sourceNode.id, {
                            isUploadingAudio: false,
                            audioUploadError: formatErrorMessage(error),
                        });
                    }
                    throw error;
                }
            }

            // 2. Video: check remote video liveness/expiry; silently re-upload to tmpfiles if expired/expiring/temp
            if (input.isVideo) {
                const rawSrc = String(input.src || '').trim();
                if (!/^https?:\/\//i.test(rawSrc)) {
                    return input;
                }

                const isTempHost = isTemporaryHostedUrl(rawSrc);
                const signedExpiringSoon = isSignedUrlExpiredByQuery(rawSrc, 5 * 60 * 1000);
                const probe = await probeRemoteMediaUrl(rawSrc, 'video');

                if (probe.alive) {
                    if (isPublicHttps443MediaUrl(rawSrc) && !signedExpiringSoon && !isTempHost) {
                        return input;
                    }
                    // Still reachable right now, but temporary/non-443/expiring soon -> silently refresh via proxy + tmpfiles
                    try {
                        let uploadPromise = uploadVideoByKey.get(rawSrc);
                        if (!uploadPromise) {
                            uploadPromise = fetchUrlAsFile(rawSrc, 'video', sourceNode?.title || input.title || 'reference-video', true)
                                .then((file) => uploadAudioToTmpFiles(file, file.name))
                                .then(({ url, expiresAt }) => ({ url, expiresAt }));
                            uploadVideoByKey.set(rawSrc, uploadPromise);
                        }
                        const uploaded = await uploadPromise;
                        if (sourceNode && isTempHost) {
                            updateNodeData(sourceNode.id, { videoSrc: uploaded.url });
                        }
                        return { ...input, src: uploaded.url };
                    } catch {
                        return input;
                    }
                }

                if (probe.definitive || signedExpiringSoon || isTempHost) {
                    const localVideoFallback = findLocalVideoFallback(sourceNode);
                    if (localVideoFallback) {
                        let uploadPromise = uploadVideoByKey.get(localVideoFallback);
                        if (!uploadPromise) {
                            uploadPromise = fetchUrlAsFile(localVideoFallback, 'video', sourceNode?.title || input.title || 'reference-video', false)
                                .then((file) => uploadAudioToTmpFiles(file, file.name))
                                .then(({ url, expiresAt }) => ({ url, expiresAt }));
                            uploadVideoByKey.set(localVideoFallback, uploadPromise);
                        }
                        const uploaded = await uploadPromise;
                        if (sourceNode && isTempHost) {
                            updateNodeData(sourceNode.id, { videoSrc: uploaded.url });
                        }
                        return { ...input, src: uploaded.url };
                    }
                }

                return input;
            }

            // 3. Image: check remote image liveness/expiry; silently re-upload local fallback to ImgBB if expired/dead
            const rawImageSrc = String(input.src || '').trim();
            if (!/^https?:\/\//i.test(rawImageSrc)) {
                return input;
            }

            const isTempImage = isTemporaryHostedUrl(rawImageSrc);
            const signedImageExpired = isSignedUrlExpiredByQuery(rawImageSrc);
            const imageProbe = signedImageExpired
                ? { alive: false, definitive: true }
                : await probeRemoteMediaUrl(rawImageSrc, 'image');

            const imageNeedsReupload =
                signedImageExpired ||
                (imageProbe.definitive && !imageProbe.alive) ||
                (isTempImage && !imageProbe.alive);

            if (!imageNeedsReupload) {
                return input;
            }

            const localImageFallback = findLocalImageFallback(sourceNode, rawImageSrc);
            if (!localImageFallback) {
                return input;
            }

            let imageUploadPromise = uploadImageBySource.get(localImageFallback);
            if (!imageUploadPromise) {
                imageUploadPromise = uploadImageSourceToImgbb(localImageFallback);
                uploadImageBySource.set(localImageFallback, imageUploadPromise);
            }

            try {
                const freshUrl = await imageUploadPromise;
                if (sourceNode) {
                    updateNodeData(sourceNode.id, { originalImageSrc: freshUrl });
                }
                return { ...input, src: freshUrl };
            } catch {
                return input;
            }
        }));
    }, [updateNodeData]);

    const handleGenerate = useCallback(async (
        nodeId: string,
        immediateOverrides?: Partial<NodeData>,
        options?: { silent?: boolean; throwOnError?: boolean }
    ): Promise<{ nodeId: string; results?: string[]; optimizedPrompt?: string } | undefined> => {
        if (backgroundTaskManager.isNodeRunning(projectId, nodeId)) {
            if (options?.throwOnError) throw new Error(`Node ${nodeId} is already generating.`);
            return;
        }

        const node = nodesRef.current.find(n => n.id === nodeId);
        if (!node) {
            if (options?.throwOnError) throw new Error(`Node not found: ${nodeId}`);
            return;
        }

        const effectiveNode: NodeData = { ...node, ...(immediateOverrides || {}) };
        const inputs = getInputImages(effectiveNode.id);

        return await backgroundTaskManager.startNodeGeneration({
            projectId,
            nodeId,
            effectiveNode,
            immediateOverrides,
            inputs,
            prepareVideoInputs,
            silent: options?.silent,
            throwOnError: options?.throwOnError,
        });
    }, [projectId, getInputImages, prepareVideoInputs]);

    const handleMaximize = useCallback((
        nodeId: string,
        setPreviewMedia: (media: { url: string, type: 'image' | 'video' } | null) => void,
        media?: { url: string; type: 'image' | 'video' }
    ) => {
        if (media?.url) {
            setPreviewMedia(media);
            return;
        }
        const node = nodesRef.current.find(n => n.id === nodeId);
        if (!node) return;
        if (node.videoSrc) setPreviewMedia({ url: node.videoSrc, type: 'video' });
        else if (node.originalImageSrc || node.imageSrc) setPreviewMedia({ url: node.originalImageSrc || node.imageSrc || '', type: 'image' });
        else alert("No content to preview.");
    }, []);

    const handleDownload = useCallback(async (nodeId: string) => {
        const node = nodesRef.current.find(n => n.id === nodeId);
        if (!node) return;
        if (node.audioFile instanceof File) {
            const blobUrl = URL.createObjectURL(node.audioFile);
            const link = document.createElement('a');
            link.href = blobUrl;
            link.download = node.audioFile.name || `${node.title.replace(/\s+/g, '_')}_${Date.now()}.mp3`;
            document.body.appendChild(link);
            link.click();
            document.body.removeChild(link);
            URL.revokeObjectURL(blobUrl);
            return;
        }
        const url = node.audioSrc || node.videoSrc || node.originalImageSrc || node.imageSrc;
        if (!url) { alert("No content to download."); return; }
        
        const sourceExtension = node.audioFileName?.match(/\.([a-z0-9]+)$/i)?.[1];
        const ext = node.audioSrc ? (sourceExtension || 'mp3') : node.videoSrc ? 'mp4' : 'png';
        const filename = `${node.title.replace(/\s+/g, '_')}_${Date.now()}.${ext}`;

        try {
            const response = await fetch(url);
            const blob = await response.blob();
            const blobUrl = URL.createObjectURL(blob as Blob);
            const link = document.createElement('a');
            link.href = blobUrl;
            link.download = filename;
            document.body.appendChild(link);
            link.click();
            document.body.removeChild(link);
            URL.revokeObjectURL(blobUrl);
        } catch (e) {
            const link = document.createElement('a');
            link.href = url;
            link.download = filename;
            link.target = "_blank"; 
            document.body.appendChild(link);
            link.click();
            document.body.removeChild(link);
        }
    }, []);

    const handleAlign = useCallback((direction: 'UP' | 'DOWN' | 'LEFT' | 'RIGHT') => {
        if (selectedNodeIds.size < 2) return;

        setNodes(prevNodes => {
            const selected = prevNodes.filter(n => selectedNodeIds.has(n.id));
            const updatedNodes = selected.map(n => ({ ...n })); 

            const isVerticalAlign = direction === 'UP' || direction === 'DOWN';
            
            const OVERLAP_THRESHOLD = 10;
            const isOverlap = (a: NodeData, b: NodeData) => {
                if (isVerticalAlign) {
                    const overlap = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
                    return overlap > OVERLAP_THRESHOLD;
                } else {
                    const overlap = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
                    return overlap > OVERLAP_THRESHOLD;
                }
            };

            const clusters: NodeData[][] = [];
            const visited = new Set<string>();

            for (const node of updatedNodes) {
                if (visited.has(node.id)) continue;
                const cluster = [node];
                visited.add(node.id);
                const queue = [node];

                while (queue.length > 0) {
                    const current = queue.shift()!;
                    for (const other of updatedNodes) {
                        if (!visited.has(other.id) && isOverlap(current, other)) {
                            visited.add(other.id);
                            cluster.push(other);
                            queue.push(other);
                        }
                    }
                }
                clusters.push(cluster);
            }

            const minTop = Math.min(...updatedNodes.map(n => n.y));
            const maxBottom = Math.max(...updatedNodes.map(n => n.y + n.height));
            const minLeft = Math.min(...updatedNodes.map(n => n.x));
            const maxRight = Math.max(...updatedNodes.map(n => n.x + n.width));

            const HORIZONTAL_GAP = 20; 
            const VERTICAL_GAP = 60;   

            clusters.forEach(cluster => {
                if (direction === 'UP') {
                    cluster.sort((a, b) => (a.y - b.y) || a.id.localeCompare(b.id));
                    let currentY = minTop;
                    cluster.forEach((node) => {
                        node.y = currentY;
                        currentY += node.height + VERTICAL_GAP;
                    });
                } else if (direction === 'DOWN') {
                    cluster.sort((a, b) => (b.y - a.y) || a.id.localeCompare(b.id)); 
                    let currentBottom = maxBottom;
                    cluster.forEach((node) => {
                        node.y = currentBottom - node.height;
                        currentBottom -= (node.height + VERTICAL_GAP);
                    });
                } else if (direction === 'LEFT') {
                    cluster.sort((a, b) => (a.x - b.x) || a.id.localeCompare(b.id));
                    let currentX = minLeft;
                    cluster.forEach((node) => {
                        node.x = currentX;
                        currentX += node.width + HORIZONTAL_GAP;
                    });
                } else if (direction === 'RIGHT') {
                    cluster.sort((a, b) => (b.x - a.x) || a.id.localeCompare(b.id)); 
                    let currentRight = maxRight;
                    cluster.forEach((node) => {
                        node.x = currentRight - node.width;
                        currentRight -= (node.width + HORIZONTAL_GAP);
                    });
                }
            });

            // Preserve the original array order (only swap in the repositioned selected
            // nodes). Reordering would churn node order/z-index and force React to move
            // many DOM elements, causing the alignment stutter.
            const updatedById = new Map(updatedNodes.map(n => [n.id, n]));
            return prevNodes.map(n => updatedById.get(n.id) ?? n);
        });
    }, [selectedNodeIds, setNodes]);

    const handleToolbarAction = useCallback((nodeId: string, actionId: string) => {
        const node = nodes.find(n => n.id === nodeId);
        if (!node) return;

        const newActiveItem = node.activeToolbarItem === actionId ? undefined : actionId;
        updateNodeData(nodeId, { activeToolbarItem: newActiveItem });

        if (newActiveItem === 'start_end') {
            const videoNode = node;
            const inputCount = connections.filter(c => c.targetId === nodeId).length;
            if (inputCount === 0) {
                const startNodeId = generateId();
                const endNodeId = generateId();
                const xOffset = 380;
                const yOffset = 260;
                const nodeWidth = 320;
                const nodeHeight = 240; 
                const startNode: NodeData = {
                    id: startNodeId, type: NodeType.ORIGINAL_IMAGE, x: videoNode.x - xOffset, y: videoNode.y, width: nodeWidth, height: nodeHeight, 
                    title: 'Start Frame', imageSrc: '', aspectRatio: '16:9', outputArtifacts: []
                };
                const endNode: NodeData = {
                    id: endNodeId, type: NodeType.ORIGINAL_IMAGE, x: videoNode.x - xOffset, y: videoNode.y + yOffset, width: nodeWidth, height: nodeHeight,
                    title: 'End Frame', imageSrc: '', aspectRatio: '16:9', outputArtifacts: []
                };
                setNodes(prev => [...prev, startNode, endNode]);
                setConnections(prev => [...prev, { id: generateId(), sourceId: startNodeId, targetId: nodeId }, { id: generateId(), sourceId: endNodeId, targetId: nodeId }]);
            }
        }
    }, [nodes, connections, updateNodeData, setNodes, setConnections]);

    return {
        addNode,
        addAudioNodeFromFile,
        deleteNode,
        handleGenerate,
        handleMaximize,
        handleDownload,
        handleAlign,
        handleToolbarAction,
        generateId,
    };
};
