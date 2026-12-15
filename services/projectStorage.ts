import { CanvasTransform, Connection, NodeData, NodeType, ProjectMeta } from '../types';
import { isPendingTaskResumable } from './mode/taskPoller';
import { downloadWorkflowSnapshot, parseWorkflowFileContent } from './workflowSerialization';

export interface PersistedCanvasSnapshot {
    nodes: NodeData[];
    connections: Connection[];
    transform: CanvasTransform;
    canvasBg: string;
    deletedNodes: NodeData[];
    updatedAt: number;
}

const CANVAS_DB_NAME = 'canvas_state_db';
const CANVAS_DB_VERSION = 1;
const CANVAS_STORE_NAME = 'snapshots';

// Legacy single-canvas keys (preserved untouched during migration for safety)
const LEGACY_SNAPSHOT_KEY = 'latest';
const LEGACY_GRAPH_KEY = 'latest_graph';
const LEGACY_MEDIA_KEY = 'latest_media';
const LEGACY_UPDATED_AT_KEY = 'canvas_state_updated_at';

// Multi-project IndexedDB & localStorage keys
const PROJECTS_INDEX_KEY = 'projects_index';
const PROJECTS_MIGRATED_KEY = 'projects_migrated_v1';
const LS_PROJECTS_INDEX_KEY = 'canvas_projects_index_v1';
const LS_PROJECTS_MIGRATED_KEY = 'canvas_projects_migrated_v1';
const LS_LAST_PROJECT_ID_KEY = 'canvas_last_project_id';

export const getProjectGraphKey = (projectId: string) => `project:${projectId}:graph`;
export const getProjectMediaKey = (projectId: string) => `project:${projectId}:media`;
const getProjectFallbackKey = (projectId: string) => `canvas_project_fallback_${projectId}`;

export const MEDIA_FIELDS = [
    'imageSrc',
    'originalImageSrc',
    'videoSrc',
    'audioSrc',
    'audioFile',
    'outputArtifacts',
    'outputOriginalArtifacts',
] as const;
export type MediaField = typeof MEDIA_FIELDS[number];
export type NodeMedia = Partial<Pick<NodeData, MediaField>>;

let canvasDbPromise: Promise<IDBDatabase | null> | null = null;
let canvasDbAvailable: boolean | null = null;

export const isCanvasDbAvailable = (): boolean | null => canvasDbAvailable;

export const loadState = <T,>(key: string, fallback: T): T => {
    try {
        const item = localStorage.getItem(key);
        return item ? JSON.parse(item) : fallback;
    } catch (e) {
        console.warn(`Failed to load ${key} from storage`, e);
        return fallback;
    }
};

export const isBlobUrl = (url?: string): boolean => !!url && url.startsWith('blob:');
export const isInlineMediaUrl = (url?: string): boolean => !!url && (url.startsWith('data:') || url.startsWith('blob:'));

export const splitNodeMedia = (node: NodeData): { light: NodeData; media: NodeMedia | null } => {
    let media: NodeMedia | null = null;
    let light: NodeData = node;

    for (const field of MEDIA_FIELDS) {
        if (node[field] === undefined) continue;
        if (!media) {
            media = {};
            light = { ...node };
        }
        (media as any)[field] = node[field];
        delete (light as any)[field];
    }

    return { light, media };
};

export const mergeNodeMedia = (node: NodeData, media?: NodeMedia | null): NodeData =>
    media ? { ...node, ...media } : node;

export const isSameMediaMap = (a: Record<string, NodeMedia> | null, b: Record<string, NodeMedia>): boolean => {
    if (!a) return false;
    const aKeys = Object.keys(a);
    if (aKeys.length !== Object.keys(b).length) return false;
    for (const id of aKeys) {
        const prev = a[id];
        const next = b[id];
        if (!next) return false;
        for (const field of MEDIA_FIELDS) {
            if (prev[field] !== next[field]) return false;
        }
    }
    return true;
};

export const buildMediaMap = (...nodeLists: NodeData[][]): Record<string, NodeMedia> => {
    const map: Record<string, NodeMedia> = {};
    for (const list of nodeLists) {
        for (const node of list) {
            const { media } = splitNodeMedia(node);
            if (media) map[node.id] = media;
        }
    }
    return map;
};

export const normalizeNodesForLoad = (nodes: NodeData[]): NodeData[] => {
    return nodes.map((node) => {
        const resumablePendingTask = isPendingTaskResumable(node.pendingTask) ? node.pendingTask : undefined;
        const updates: Partial<NodeData> = {
            isLoading: Boolean(resumablePendingTask),
            pendingTask: resumablePendingTask,
        };
        const hadBlobImageSrc = isBlobUrl(node.imageSrc);
        const hadBlobOriginalImageSrc = isBlobUrl(node.originalImageSrc);
        const hadBlobVideoSrc = isBlobUrl(node.videoSrc);
        const hadBlobAudioSrc = isBlobUrl(node.audioSrc);
        const isVideoNode = node.type === 'TEXT_TO_VIDEO';
        const isAudioNode = node.type === 'AUDIO';

        if (hadBlobImageSrc) updates.imageSrc = undefined;
        if (hadBlobOriginalImageSrc) updates.originalImageSrc = undefined;
        if (hadBlobVideoSrc) updates.videoSrc = undefined;
        if (hadBlobAudioSrc) updates.audioSrc = undefined;

        if (node.audioUrlExpiresAt && node.audioUrlExpiresAt <= Date.now()) {
            updates.audioSrc = undefined;
            updates.audioUrlExpiresAt = undefined;
        }

        const displayArtifacts = node.outputArtifacts || [];
        const originalArtifacts = node.outputOriginalArtifacts || [];
        if (displayArtifacts.length > 0 || originalArtifacts.length > 0) {
            const normalizedPairs: { display: string; original: string }[] = [];
            const total = Math.max(displayArtifacts.length, originalArtifacts.length);
            for (let i = 0; i < total; i++) {
                const displayCandidate = displayArtifacts[i];
                const originalCandidate = originalArtifacts[i];
                if (!displayCandidate && !originalCandidate) continue;
                const validDisplay = displayCandidate && !isBlobUrl(displayCandidate) ? displayCandidate : undefined;
                const validOriginal = originalCandidate && !isBlobUrl(originalCandidate) ? originalCandidate : undefined;
                if (!validDisplay && !validOriginal) continue;
                const displayCanActAsOriginal = !!validDisplay && !isInlineMediaUrl(validDisplay);
                normalizedPairs.push({
                    display: validDisplay || validOriginal || '',
                    original: validOriginal || (displayCanActAsOriginal ? validDisplay || '' : ''),
                });
            }

            updates.outputArtifacts = normalizedPairs.map((pair) => pair.display);
            if (!isVideoNode && !isAudioNode) {
                updates.outputOriginalArtifacts = normalizedPairs.map((pair) => pair.original);
            }

            if (normalizedPairs.length > 0) {
                if (isVideoNode) {
                    if (hadBlobVideoSrc || !node.videoSrc) {
                        updates.videoSrc = normalizedPairs[0].display;
                    }
                } else if (!isAudioNode) {
                    if (hadBlobImageSrc || hadBlobOriginalImageSrc || !node.imageSrc || !node.originalImageSrc) {
                        updates.imageSrc = normalizedPairs[0].display;
                        updates.originalImageSrc = normalizedPairs[0].original;
                    }
                }
            }
        }

        if (!isVideoNode && !isAudioNode) {
            const resolvedImageSrc = hadBlobImageSrc ? updates.imageSrc : (updates.imageSrc ?? node.imageSrc);
            const resolvedOriginalSrc = hadBlobOriginalImageSrc
                ? updates.originalImageSrc
                : (updates.originalImageSrc ?? node.originalImageSrc ?? node.imageSrc);

            if (!resolvedOriginalSrc && resolvedImageSrc && (!node.outputOriginalArtifacts || node.outputOriginalArtifacts.length === 0)) {
                updates.originalImageSrc = resolvedImageSrc;
            }
            if (!resolvedImageSrc && resolvedOriginalSrc) {
                updates.imageSrc = resolvedOriginalSrc;
            }
        }

        return { ...node, ...updates };
    });
};

export const stripHeavyMediaForFallback = (nodes: NodeData[]): NodeData[] => {
    return nodes.map((node) => {
        const nextNode: NodeData = { ...node };
        const isVideoNode = nextNode.type === 'TEXT_TO_VIDEO';
        const isAudioNode = nextNode.type === 'AUDIO';

        if (isInlineMediaUrl(nextNode.imageSrc)) nextNode.imageSrc = undefined;
        if (isInlineMediaUrl(nextNode.originalImageSrc)) nextNode.originalImageSrc = undefined;
        if (isInlineMediaUrl(nextNode.videoSrc)) nextNode.videoSrc = undefined;
        if (isInlineMediaUrl(nextNode.audioSrc)) nextNode.audioSrc = undefined;
        if (nextNode.audioFile) nextNode.audioFile = undefined;

        const displayArtifacts = nextNode.outputArtifacts || [];
        const originalArtifacts = nextNode.outputOriginalArtifacts || [];
        if (displayArtifacts.length > 0 || originalArtifacts.length > 0) {
            const pairs: { display: string; original: string }[] = [];
            const total = Math.max(displayArtifacts.length, originalArtifacts.length);
            for (let i = 0; i < total; i++) {
                const displayCandidate = displayArtifacts[i];
                const originalCandidate = originalArtifacts[i];
                if (!displayCandidate && !originalCandidate) continue;
                const validDisplay = displayCandidate && !isInlineMediaUrl(displayCandidate) ? displayCandidate : undefined;
                const validOriginal = originalCandidate && !isInlineMediaUrl(originalCandidate) ? originalCandidate : undefined;
                if (!validDisplay && !validOriginal) continue;
                pairs.push({
                    display: validDisplay || validOriginal || '',
                    original: validOriginal || validDisplay || '',
                });
            }
            nextNode.outputArtifacts = pairs.map((pair) => pair.display);
            if (!isVideoNode && !isAudioNode) {
                nextNode.outputOriginalArtifacts = pairs.map((pair) => pair.original);
            }

            if (pairs.length > 0) {
                if (isVideoNode) {
                    if (!nextNode.videoSrc) nextNode.videoSrc = pairs[0].display;
                } else if (!isAudioNode) {
                    if (!nextNode.imageSrc) nextNode.imageSrc = pairs[0].display;
                    if (!nextNode.originalImageSrc) nextNode.originalImageSrc = pairs[0].original;
                }
            }
        }

        if (!isVideoNode && !isAudioNode) {
            if (!nextNode.originalImageSrc && nextNode.imageSrc && (!nextNode.outputOriginalArtifacts || nextNode.outputOriginalArtifacts.length === 0)) {
                nextNode.originalImageSrc = nextNode.imageSrc;
            }
            if (!nextNode.imageSrc && nextNode.originalImageSrc) {
                nextNode.imageSrc = nextNode.originalImageSrc;
            }
        }

        return nextNode;
    });
};

export const hasSameNodeIdSet = (a: NodeData[], b: NodeData[]): boolean => {
    if (a.length !== b.length) return false;
    const bIds = new Set(b.map((node) => node.id));
    for (const node of a) {
        if (!bIds.has(node.id)) return false;
    }
    return true;
};

export const countMediaRefs = (nodes: NodeData[]): number => {
    let total = 0;
    for (const node of nodes) {
        if (node.imageSrc) total += 1;
        if (node.originalImageSrc) total += 1;
        if (node.videoSrc) total += 1;
        if (node.audioSrc) total += 1;
        if (node.audioFile) total += 1;
        if (node.outputArtifacts && node.outputArtifacts.length > 0) total += node.outputArtifacts.length;
        if (node.outputOriginalArtifacts && node.outputOriginalArtifacts.length > 0) total += node.outputOriginalArtifacts.length;
    }
    return total;
};

export const getCanvasDb = (): Promise<IDBDatabase | null> => {
    if (typeof window === 'undefined' || !window.indexedDB) {
        canvasDbAvailable = false;
        return Promise.resolve(null);
    }

    if (!canvasDbPromise) {
        canvasDbPromise = new Promise<IDBDatabase | null>((resolve, reject) => {
            const request = window.indexedDB.open(CANVAS_DB_NAME, CANVAS_DB_VERSION);

            request.onupgradeneeded = () => {
                const db = request.result;
                if (!db.objectStoreNames.contains(CANVAS_STORE_NAME)) {
                    db.createObjectStore(CANVAS_STORE_NAME);
                }
            };

            request.onsuccess = () => {
                canvasDbAvailable = true;
                resolve(request.result);
            };
            request.onerror = () => reject(request.error || new Error('Failed to open canvas IndexedDB'));
        }).catch((error) => {
            canvasDbAvailable = false;
            console.warn('IndexedDB unavailable, fallback to localStorage only.', error);
            return null;
        });
    }

    return canvasDbPromise;
};

const idbGet = async <T,>(key: string): Promise<T | undefined> => {
    const db = await getCanvasDb();
    if (!db) return undefined;
    return await new Promise<T | undefined>((resolve, reject) => {
        const tx = db.transaction(CANVAS_STORE_NAME, 'readonly');
        const store = tx.objectStore(CANVAS_STORE_NAME);
        const req = store.get(key);
        tx.oncomplete = () => resolve(req.result as T | undefined);
        tx.onerror = () => reject(tx.error || new Error(`IndexedDB get failed for ${key}`));
        tx.onabort = () => reject(tx.error || new Error(`IndexedDB get aborted for ${key}`));
    });
};

const idbSet = async (entries: Array<[string, unknown]>): Promise<void> => {
    const db = await getCanvasDb();
    if (!db) return;
    await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(CANVAS_STORE_NAME, 'readwrite');
        const store = tx.objectStore(CANVAS_STORE_NAME);
        for (const [key, value] of entries) {
            store.put(value, key);
        }
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error || new Error('IndexedDB write failed'));
        tx.onabort = () => reject(tx.error || new Error('IndexedDB write aborted'));
    });
};

const idbDelete = async (keys: string[]): Promise<void> => {
    const db = await getCanvasDb();
    if (!db) return;
    await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(CANVAS_STORE_NAME, 'readwrite');
        const store = tx.objectStore(CANVAS_STORE_NAME);
        for (const key of keys) {
            store.delete(key);
        }
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error || new Error('IndexedDB delete failed'));
        tx.onabort = () => reject(tx.error || new Error('IndexedDB delete aborted'));
    });
};

export const sortProjectsList = (projects: ProjectMeta[]): ProjectMeta[] => {
    return [...projects].sort((a, b) => {
        const pinDiff = Number(!!b.pinned) - Number(!!a.pinned);
        if (pinDiff !== 0) return pinDiff;
        return (b.updatedAt || 0) - (a.updatedAt || 0);
    });
};

export const computeProjectStats = (nodes: NodeData[]) => {
    let imageCount = 0;
    let videoCount = 0;
    let audioCount = 0;

    for (const node of nodes) {
        if (node.type === NodeType.AUDIO) {
            audioCount += 1;
        } else if (node.type === NodeType.TEXT_TO_VIDEO) {
            if (node.videoSrc || (node.outputArtifacts && node.outputArtifacts.length > 0)) {
                videoCount += 1;
            }
        } else if (node.type === NodeType.TEXT_TO_IMAGE || node.type === NodeType.ORIGINAL_IMAGE) {
            if (node.imageSrc || node.originalImageSrc || (node.outputArtifacts && node.outputArtifacts.length > 0)) {
                imageCount += 1;
            }
        }
    }

    return {
        nodeCount: nodes.length,
        imageCount,
        videoCount,
        audioCount,
    };
};

const compressThumbnailDataUrl = (
    dataUrl: string,
    maxWidth = 520,
    quality = 0.72,
): Promise<string | undefined> => {
    if (typeof document === 'undefined') return Promise.resolve(undefined);
    return new Promise((resolve) => {
        const img = new Image();
        img.onload = () => {
            try {
                const scale = img.width > maxWidth ? maxWidth / img.width : 1;
                const targetW = Math.max(1, Math.round(img.width * scale));
                const targetH = Math.max(1, Math.round(img.height * scale));
                const canvas = document.createElement('canvas');
                canvas.width = targetW;
                canvas.height = targetH;
                const ctx = canvas.getContext('2d');
                if (!ctx) {
                    resolve(dataUrl.length < 200_000 ? dataUrl : undefined);
                    return;
                }
                ctx.drawImage(img, 0, 0, targetW, targetH);
                resolve(canvas.toDataURL('image/jpeg', quality));
            } catch {
                resolve(dataUrl.length < 200_000 ? dataUrl : undefined);
            }
        };
        img.onerror = () => resolve(undefined);
        img.src = dataUrl;
    });
};

export interface ProjectCoverCandidate {
    id: string;
    nodeId: string;
    title: string;
    src: string;
    type: 'image' | 'video';
}

const compressImageFileToCover = (file: File): Promise<string> => {
    const isImageMime = file.type.startsWith('image/');
    const isImageExt = /\.(png|jpe?g|webp|gif|bmp|avif|svg)$/i.test(file.name || '');
    if (!isImageMime && !isImageExt) {
        return Promise.reject(new Error('请选择有效的图片文件（JPG / PNG / WebP / GIF）。'));
    }

    return new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = async () => {
            const dataUrl = typeof reader.result === 'string' ? reader.result : '';
            if (!dataUrl) {
                reject(new Error('读取本地图片失败。'));
                return;
            }
            const compressed = await compressThumbnailDataUrl(dataUrl, 640, 0.82);
            if (!compressed) {
                reject(new Error('图片解码或压缩失败，请尝试其他图片。'));
                return;
            }
            resolve(compressed);
        };
        reader.onerror = () => reject(new Error('读取本地图片失败。'));
        reader.readAsDataURL(file);
    });
};

export const extractProjectCover = async (
    nodes: NodeData[]
): Promise<{ coverThumb?: string; coverType?: 'image' | 'video' }> => {
    let fallbackVideoSrc: string | undefined;

    for (let i = nodes.length - 1; i >= 0; i--) {
        const node = nodes[i];
        if (!node) continue;

        if (node.type === NodeType.TEXT_TO_VIDEO) {
            if (!fallbackVideoSrc) {
                const candidate = node.videoSrc || node.outputArtifacts?.[0];
                if (candidate && !isBlobUrl(candidate)) {
                    fallbackVideoSrc = candidate;
                }
            }
            continue;
        }

        if (node.type === NodeType.AUDIO) continue;

        const imgCandidate =
            node.imageSrc ||
            node.originalImageSrc ||
            node.outputArtifacts?.[0] ||
            node.outputOriginalArtifacts?.[0];

        if (!imgCandidate || isBlobUrl(imgCandidate)) continue;

        if (imgCandidate.startsWith('data:image/')) {
            const compressed = await compressThumbnailDataUrl(imgCandidate);
            if (compressed) {
                return { coverThumb: compressed, coverType: 'image' };
            }
            continue;
        }

        return { coverThumb: imgCandidate, coverType: 'image' };
    }

    if (fallbackVideoSrc) {
        return { coverThumb: fallbackVideoSrc, coverType: 'video' };
    }

    return {};
};

const writeProjectsIndexMirror = (projects: ProjectMeta[]) => {
    try {
        localStorage.setItem(LS_PROJECTS_INDEX_KEY, JSON.stringify(projects));
    } catch {
        try {
            // Strip inline thumbnails if localStorage quota is tight; IndexedDB holds full data.
            const compact = projects.map((p) => (
                p.coverThumb?.startsWith('data:') ? { ...p, coverThumb: undefined } : p
            ));
            localStorage.setItem(LS_PROJECTS_INDEX_KEY, JSON.stringify(compact));
        } catch (err) {
            console.warn('Failed to mirror projects index to localStorage', err);
        }
    }
};

export const saveProjectsIndex = async (projects: ProjectMeta[]): Promise<ProjectMeta[]> => {
    const sorted = sortProjectsList(projects);
    writeProjectsIndexMirror(sorted);
    await idbSet([[PROJECTS_INDEX_KEY, sorted]]);
    return sorted;
};

export const getLastOpenedProjectId = (): string | null => {
    try {
        return localStorage.getItem(LS_LAST_PROJECT_ID_KEY) || null;
    } catch {
        return null;
    }
};

export const setLastOpenedProjectId = (projectId: string | null) => {
    try {
        if (projectId) {
            localStorage.setItem(LS_LAST_PROJECT_ID_KEY, projectId);
        } else {
            localStorage.removeItem(LS_LAST_PROJECT_ID_KEY);
        }
    } catch {
        // Ignore storage error
    }
};

const loadLegacySnapshot = async (): Promise<PersistedCanvasSnapshot | null> => {
    let indexedSnapshot: PersistedCanvasSnapshot | null = null;
    const db = await getCanvasDb();
    if (db) {
        indexedSnapshot = await new Promise<PersistedCanvasSnapshot | null>((resolve) => {
            const tx = db.transaction(CANVAS_STORE_NAME, 'readonly');
            const store = tx.objectStore(CANVAS_STORE_NAME);
            const graphReq = store.get(LEGACY_GRAPH_KEY);
            const mediaReq = store.get(LEGACY_MEDIA_KEY);
            const legacyReq = store.get(LEGACY_SNAPSHOT_KEY);

            tx.oncomplete = () => {
                const graph = graphReq.result;
                if (graph && typeof graph === 'object') {
                    const media = (mediaReq.result || {}) as Record<string, NodeMedia>;
                    const snapshot = graph as PersistedCanvasSnapshot;
                    resolve({
                        ...snapshot,
                        nodes: (snapshot.nodes || []).map((node) => mergeNodeMedia(node, media[node.id])),
                        deletedNodes: (snapshot.deletedNodes || []).map((node) => mergeNodeMedia(node, media[node.id])),
                    });
                    return;
                }
                const legacy = legacyReq.result;
                resolve(legacy && typeof legacy === 'object' ? (legacy as PersistedCanvasSnapshot) : null);
            };
            tx.onerror = () => resolve(null);
            tx.onabort = () => resolve(null);
        });
    }

    const localNodes = normalizeNodesForLoad(loadState<NodeData[]>('canvas_nodes', []));
    const localConnections = loadState<Connection[]>('canvas_connections', []);
    const localTransform = loadState<CanvasTransform>('canvas_transform', { x: 0, y: 0, k: 1 });
    const localBg = loadState<string>('canvas_bg', '#0B0C0E');
    const localDeleted = normalizeNodesForLoad(loadState<NodeData[]>('canvas_deleted_nodes', []));
    const localUpdatedAt = loadState<number>(LEGACY_UPDATED_AT_KEY, 0);

    const indexedUpdatedAt = indexedSnapshot?.updatedAt || 0;
    const normalizedIndexedNodes = normalizeNodesForLoad(
        Array.isArray(indexedSnapshot?.nodes) ? indexedSnapshot!.nodes : []
    );
    const sameNodeSet = hasSameNodeIdSet(localNodes, normalizedIndexedNodes);
    const indexedHasMoreMedia = sameNodeSet && countMediaRefs(normalizedIndexedNodes) > countMediaRefs(localNodes);
    const shouldUseIndexed = !!indexedSnapshot && (indexedUpdatedAt >= localUpdatedAt || indexedHasMoreMedia);

    if (shouldUseIndexed && indexedSnapshot) {
        return {
            nodes: normalizedIndexedNodes,
            connections: Array.isArray(indexedSnapshot.connections) ? indexedSnapshot.connections : [],
            transform: indexedSnapshot.transform || { x: 0, y: 0, k: 1 },
            canvasBg: indexedSnapshot.canvasBg || '#0B0C0E',
            deletedNodes: normalizeNodesForLoad(
                Array.isArray(indexedSnapshot.deletedNodes) ? indexedSnapshot.deletedNodes : []
            ),
            updatedAt: indexedUpdatedAt || Date.now(),
        };
    }

    if (localNodes.length > 0 || localDeleted.length > 0) {
        return {
            nodes: localNodes,
            connections: localConnections,
            transform: localTransform,
            canvasBg: localBg,
            deletedNodes: localDeleted,
            updatedAt: localUpdatedAt || Date.now(),
        };
    }

    return null;
};

let migrationInFlight: Promise<ProjectMeta[]> | null = null;

export const loadProjectsIndex = async (): Promise<ProjectMeta[]> => {
    if (migrationInFlight) return migrationInFlight;

    const run = async (): Promise<ProjectMeta[]> => {
        const dbMigrated = await idbGet<boolean>(PROJECTS_MIGRATED_KEY);
        const lsMigrated = (() => {
            try {
                return localStorage.getItem(LS_PROJECTS_MIGRATED_KEY) === '1';
            } catch {
                return false;
            }
        })();

        if (dbMigrated || lsMigrated) {
            const indexedList = await idbGet<ProjectMeta[]>(PROJECTS_INDEX_KEY);
            if (Array.isArray(indexedList)) {
                writeProjectsIndexMirror(indexedList);
                return sortProjectsList(indexedList);
            }
            const lsList = loadState<ProjectMeta[]>(LS_PROJECTS_INDEX_KEY, []);
            return sortProjectsList(Array.isArray(lsList) ? lsList : []);
        }

        // First-time run with project management: migrate existing single-canvas data losslessly.
        const existingIndex = await idbGet<ProjectMeta[]>(PROJECTS_INDEX_KEY);
        if (Array.isArray(existingIndex) && existingIndex.length > 0) {
            await idbSet([[PROJECTS_MIGRATED_KEY, true]]);
            try { localStorage.setItem(LS_PROJECTS_MIGRATED_KEY, '1'); } catch {}
            return sortProjectsList(existingIndex);
        }

        const legacySnapshot = await loadLegacySnapshot();
        let initialProjects: ProjectMeta[] = [];

        if (legacySnapshot && (legacySnapshot.nodes.length > 0 || legacySnapshot.deletedNodes.length > 0)) {
            const migratedProject = await createProject({
                name: '默认项目',
                description: '由历史画布自动迁移',
                defaultBg: legacySnapshot.canvasBg || '#0B0C0E',
                initialSnapshot: legacySnapshot,
                skipIndexSave: true,
            });
            initialProjects = [migratedProject];
        }

        const sorted = await saveProjectsIndex(initialProjects);
        await idbSet([[PROJECTS_MIGRATED_KEY, true]]);
        try { localStorage.setItem(LS_PROJECTS_MIGRATED_KEY, '1'); } catch {}
        return sorted;
    };

    migrationInFlight = run().finally(() => {
        migrationInFlight = null;
    });
    return migrationInFlight;
};

const projectStorageQueues = new Map<string, Promise<void>>();
let projectsIndexQueue: Promise<void> = Promise.resolve();

export const enqueueProjectStorageTask = async <T,>(
    projectId: string,
    work: () => Promise<T>,
): Promise<T> => {
    const prev = projectStorageQueues.get(projectId) || Promise.resolve();
    const runPromise = prev.catch(() => undefined).then(() => work());
    const settledQueue = runPromise.then(
        () => undefined,
        () => undefined,
    );
    projectStorageQueues.set(projectId, settledQueue);
    try {
        return await runPromise;
    } finally {
        if (projectStorageQueues.get(projectId) === settledQueue) {
            projectStorageQueues.delete(projectId);
        }
    }
};

const enqueueProjectsIndexTask = async <T,>(work: () => Promise<T>): Promise<T> => {
    const runPromise = projectsIndexQueue.catch(() => undefined).then(() => work());
    projectsIndexQueue = runPromise.then(
        () => undefined,
        () => undefined,
    );
    return await runPromise;
};

const writeProjectSnapshotUnlocked = async (
    projectId: string,
    snapshot: PersistedCanvasSnapshot,
    media: Record<string, NodeMedia> | null,
): Promise<void> => {
    const graphSnapshot: PersistedCanvasSnapshot = {
        ...snapshot,
        nodes: snapshot.nodes.map((node) => splitNodeMedia(node).light),
        deletedNodes: snapshot.deletedNodes.map((node) => splitNodeMedia(node).light),
    };

    const db = await getCanvasDb();
    if (db) {
        const entries: Array<[string, unknown]> = [[getProjectGraphKey(projectId), graphSnapshot]];
        if (media) {
            entries.push([getProjectMediaKey(projectId), media]);
        }
        await idbSet(entries);
    }

    // Only keep a localStorage snapshot when IndexedDB is unavailable.
    if (canvasDbAvailable === false) {
        const key = getProjectFallbackKey(projectId);
        try {
            localStorage.setItem(key, JSON.stringify(snapshot));
        } catch {
            try {
                const stripped: PersistedCanvasSnapshot = {
                    ...snapshot,
                    nodes: stripHeavyMediaForFallback(snapshot.nodes),
                    deletedNodes: stripHeavyMediaForFallback(snapshot.deletedNodes),
                };
                localStorage.setItem(key, JSON.stringify(stripped));
            } catch (err) {
                console.warn(`Failed to persist fallback snapshot for project ${projectId}`, err);
            }
        }
    }
};

export const saveProjectSnapshot = async (
    projectId: string,
    snapshot: PersistedCanvasSnapshot,
    media: Record<string, NodeMedia> | null,
): Promise<void> => {
    await enqueueProjectStorageTask(projectId, () => writeProjectSnapshotUnlocked(projectId, snapshot, media));
};

export const loadProjectGraphOnly = async (projectId: string): Promise<PersistedCanvasSnapshot | null> => {
    const db = await getCanvasDb();
    if (db) {
        const graph = await idbGet<PersistedCanvasSnapshot>(getProjectGraphKey(projectId));
        if (graph && typeof graph === 'object') {
            return graph;
        }
        return null;
    }

    const fallback = loadState<PersistedCanvasSnapshot | null>(getProjectFallbackKey(projectId), null);
    return fallback && typeof fallback === 'object' ? fallback : null;
};

const readProjectSnapshotUnlocked = async (projectId: string): Promise<PersistedCanvasSnapshot | null> => {
    const db = await getCanvasDb();
    if (db) {
        const result = await new Promise<PersistedCanvasSnapshot | null>((resolve, reject) => {
            const tx = db.transaction(CANVAS_STORE_NAME, 'readonly');
            const store = tx.objectStore(CANVAS_STORE_NAME);
            const graphReq = store.get(getProjectGraphKey(projectId));
            const mediaReq = store.get(getProjectMediaKey(projectId));

            tx.oncomplete = () => {
                const graph = graphReq.result;
                if (!graph || typeof graph !== 'object') {
                    resolve(null);
                    return;
                }
                const media = (mediaReq.result || {}) as Record<string, NodeMedia>;
                const snapshot = graph as PersistedCanvasSnapshot;
                resolve({
                    ...snapshot,
                    nodes: (snapshot.nodes || []).map((node) => mergeNodeMedia(node, media[node.id])),
                    deletedNodes: (snapshot.deletedNodes || []).map((node) => mergeNodeMedia(node, media[node.id])),
                });
            };
            tx.onerror = () => reject(tx.error || new Error('IndexedDB read failed'));
            tx.onabort = () => reject(tx.error || new Error('IndexedDB read aborted'));
        });
        if (result) return result;
    }

    const fallback = loadState<PersistedCanvasSnapshot | null>(getProjectFallbackKey(projectId), null);
    return fallback && typeof fallback === 'object' ? fallback : null;
};

export const loadProjectSnapshot = async (projectId: string): Promise<PersistedCanvasSnapshot | null> => {
    return await readProjectSnapshotUnlocked(projectId);
};

export const patchStoredProjectNode = async (
    projectId: string,
    nodeId: string,
    updater: (node: NodeData) => NodeData | null,
): Promise<{ applied: boolean; updatedMeta: ProjectMeta | null }> => {
    return await enqueueProjectStorageTask(projectId, async () => {
        const snapshot = await readProjectSnapshotUnlocked(projectId);
        if (!snapshot || !Array.isArray(snapshot.nodes)) {
            return { applied: false, updatedMeta: null };
        }

        let targetFound = false;
        let changed = false;
        const nextNodes = snapshot.nodes.map((node) => {
            if (node.id !== nodeId) return node;
            targetFound = true;
            const next = updater(node);
            if (!next || next === node) return node;
            changed = true;
            return next;
        });

        if (!targetFound || !changed) {
            return { applied: false, updatedMeta: null };
        }

        const prevMediaMap = buildMediaMap(snapshot.nodes, snapshot.deletedNodes || []);
        const nextMediaMap = buildMediaMap(nextNodes, snapshot.deletedNodes || []);
        const mediaChanged = !isSameMediaMap(prevMediaMap, nextMediaMap);
        const nextUpdatedAt = Date.now();
        const nextSnapshot: PersistedCanvasSnapshot = {
            ...snapshot,
            nodes: nextNodes,
            updatedAt: nextUpdatedAt,
        };

        await writeProjectSnapshotUnlocked(projectId, nextSnapshot, mediaChanged ? nextMediaMap : null);
        const updatedMeta = await syncProjectMetaFromSnapshot(projectId, nextNodes, mediaChanged, nextUpdatedAt);
        return { applied: true, updatedMeta };
    });
};

export const createProject = async (input: {
    name: string;
    description?: string;
    defaultBg?: string;
    initialSnapshot?: Partial<PersistedCanvasSnapshot>;
    skipIndexSave?: boolean;
}): Promise<ProjectMeta> => {
    const now = Date.now();
    const id = `proj_${now}_${Math.random().toString(36).slice(2, 8)}`;
    const nodes = normalizeNodesForLoad(Array.isArray(input.initialSnapshot?.nodes) ? input.initialSnapshot!.nodes : []);
    const deletedNodes = normalizeNodesForLoad(Array.isArray(input.initialSnapshot?.deletedNodes) ? input.initialSnapshot!.deletedNodes : []);
    const connections = Array.isArray(input.initialSnapshot?.connections) ? input.initialSnapshot!.connections : [];
    const transform = input.initialSnapshot?.transform || { x: 0, y: 0, k: 1 };
    const canvasBg = input.initialSnapshot?.canvasBg || input.defaultBg || '#0B0C0E';
    const updatedAt = input.initialSnapshot?.updatedAt || now;

    const snapshot: PersistedCanvasSnapshot = {
        nodes,
        connections,
        transform,
        canvasBg,
        deletedNodes,
        updatedAt,
    };

    const mediaMap = buildMediaMap(nodes, deletedNodes);
    await saveProjectSnapshot(id, snapshot, Object.keys(mediaMap).length > 0 ? mediaMap : {});

    const stats = computeProjectStats(nodes);
    const cover = await extractProjectCover(nodes);
    const meta: ProjectMeta = {
        id,
        name: input.name.trim() || '未命名项目',
        description: input.description?.trim() || undefined,
        createdAt: now,
        updatedAt,
        pinned: false,
        ...stats,
        ...cover,
    };

    if (!input.skipIndexSave) {
        const existing = await loadProjectsIndex();
        await saveProjectsIndex([meta, ...existing]);
    }

    return meta;
};

export const updateProjectMeta = async (
    id: string,
    patch: Partial<Pick<ProjectMeta, 'name' | 'description' | 'pinned'>>,
): Promise<ProjectMeta[]> => {
    const current = await loadProjectsIndex();
    const now = Date.now();
    const updated = current.map((project) => {
        if (project.id !== id) return project;
        const shouldBumpTime = patch.name !== undefined || patch.description !== undefined;
        return {
            ...project,
            ...patch,
            name: patch.name !== undefined ? (patch.name.trim() || project.name) : project.name,
            description: patch.description !== undefined ? (patch.description.trim() || undefined) : project.description,
            updatedAt: shouldBumpTime ? now : project.updatedAt,
        };
    });
    return await saveProjectsIndex(updated);
};

export const duplicateProject = async (sourceId: string): Promise<ProjectMeta | null> => {
    const current = await loadProjectsIndex();
    const source = current.find((p) => p.id === sourceId);
    if (!source) return null;

    const now = Date.now();
    const newId = `proj_${now}_${Math.random().toString(36).slice(2, 8)}`;

    const db = await getCanvasDb();
    let copied = false;
    if (db) {
        const rawGraph = await idbGet<PersistedCanvasSnapshot>(getProjectGraphKey(sourceId));
        const rawMedia = await idbGet<Record<string, NodeMedia>>(getProjectMediaKey(sourceId));
        if (rawGraph) {
            await idbSet([
                [getProjectGraphKey(newId), { ...rawGraph, updatedAt: now }],
                [getProjectMediaKey(newId), rawMedia || {}],
            ]);
            copied = true;
        }
    }

    if (!copied) {
        const snapshot = await loadProjectSnapshot(sourceId);
        if (snapshot) {
            const mediaMap = buildMediaMap(snapshot.nodes, snapshot.deletedNodes);
            await saveProjectSnapshot(newId, { ...snapshot, updatedAt: now }, mediaMap);
        } else {
            await saveProjectSnapshot(
                newId,
                { nodes: [], connections: [], transform: { x: 0, y: 0, k: 1 }, canvasBg: '#0B0C0E', deletedNodes: [], updatedAt: now },
                {}
            );
        }
    }

    const clonedMeta: ProjectMeta = {
        ...source,
        id: newId,
        name: `${source.name} 副本`,
        createdAt: now,
        updatedAt: now,
        pinned: false,
    };

    await saveProjectsIndex([clonedMeta, ...current]);
    return clonedMeta;
};

export const deleteProject = async (id: string): Promise<ProjectMeta[]> => {
    await idbDelete([getProjectGraphKey(id), getProjectMediaKey(id)]);
    try {
        localStorage.removeItem(getProjectFallbackKey(id));
    } catch {}
    if (getLastOpenedProjectId() === id) {
        setLastOpenedProjectId(null);
    }

    const current = await loadProjectsIndex();
    const filtered = current.filter((p) => p.id !== id);
    return await saveProjectsIndex(filtered);
};

export const syncProjectMetaFromSnapshot = async (
    projectId: string,
    nodes: NodeData[],
    mediaChanged: boolean,
    updatedAt: number,
): Promise<ProjectMeta | null> => {
    return await enqueueProjectsIndexTask(async () => {
        const current = await loadProjectsIndex();
        const target = current.find((p) => p.id === projectId);
        if (!target) return null;

        const stats = computeProjectStats(nodes);
        const hasAnyMedia = stats.imageCount > 0 || stats.videoCount > 0;
        const preserveCustomCover = !!target.coverCustom && !!target.coverThumb;
        let coverUpdate: { coverThumb?: string; coverType?: 'image' | 'video' } | null = null;

        if (!preserveCustomCover && (mediaChanged || (!target.coverThumb && hasAnyMedia))) {
            coverUpdate = await extractProjectCover(nodes);
        }

        const updatedMeta: ProjectMeta = {
            ...target,
            ...stats,
            updatedAt,
            ...(coverUpdate !== null
                ? { coverThumb: coverUpdate.coverThumb, coverType: coverUpdate.coverType }
                : {}),
        };

        const nextList = current.map((p) => (p.id === projectId ? updatedMeta : p));
        await saveProjectsIndex(nextList);
        return updatedMeta;
    });
};

export const listProjectCanvasMedia = async (projectId: string): Promise<ProjectCoverCandidate[]> => {
    const snapshot = await loadProjectSnapshot(projectId);
    const nodes = normalizeNodesForLoad(Array.isArray(snapshot?.nodes) ? snapshot!.nodes : []);
    const candidates: ProjectCoverCandidate[] = [];
    const seenSrc = new Set<string>();

    const pushCandidate = (node: NodeData, src: string | undefined, type: 'image' | 'video', indexSuffix: string) => {
        if (!src || isBlobUrl(src) || seenSrc.has(src)) return;
        seenSrc.add(src);
        candidates.push({
            id: `${node.id}:${indexSuffix}`,
            nodeId: node.id,
            title: node.title?.trim() || (type === 'video' ? '视频节点' : '图片节点'),
            src,
            type,
        });
    };

    for (let i = nodes.length - 1; i >= 0; i--) {
        const node = nodes[i];
        if (!node) continue;
        if (node.type === NodeType.AUDIO) continue;

        if (node.type === NodeType.TEXT_TO_VIDEO) {
            pushCandidate(node, node.videoSrc, 'video', 'primary');
            (node.outputArtifacts || []).forEach((src, idx) => {
                pushCandidate(node, src, 'video', `art_${idx}`);
            });
            continue;
        }

        pushCandidate(node, node.imageSrc, 'image', 'primary');
        const artifacts = node.outputArtifacts || [];
        artifacts.forEach((src, idx) => {
            pushCandidate(node, src, 'image', `art_${idx}`);
        });
        if (!node.imageSrc && artifacts.length === 0) {
            pushCandidate(node, node.originalImageSrc, 'image', 'orig');
        }
    }

    return candidates;
};

export const setProjectCustomCover = async (
    projectId: string,
    input: { type: 'image' | 'video'; src?: string; file?: File },
): Promise<ProjectMeta[]> => {
    let coverThumb: string | undefined;
    let coverType: 'image' | 'video' = input.type;

    if (input.file) {
        coverThumb = await compressImageFileToCover(input.file);
        coverType = 'image';
    } else if (input.src) {
        if (input.type === 'image' && input.src.startsWith('data:image/')) {
            coverThumb = (await compressThumbnailDataUrl(input.src, 640, 0.82)) || input.src;
        } else {
            coverThumb = input.src;
        }
    } else {
        throw new Error('请选择封面素材或上传本地图片。');
    }

    const current = await loadProjectsIndex();
    const now = Date.now();
    const updated = current.map((project) => (
        project.id === projectId
            ? {
                  ...project,
                  coverThumb,
                  coverType,
                  coverCustom: true,
                  updatedAt: now,
              }
            : project
    ));
    return await saveProjectsIndex(updated);
};

export const resetProjectCoverToAuto = async (projectId: string): Promise<ProjectMeta[]> => {
    const snapshot = await loadProjectSnapshot(projectId);
    const nodes = normalizeNodesForLoad(Array.isArray(snapshot?.nodes) ? snapshot!.nodes : []);
    const autoCover = await extractProjectCover(nodes);
    const current = await loadProjectsIndex();
    const now = Date.now();
    const updated = current.map((project) => (
        project.id === projectId
            ? {
                  ...project,
                  coverThumb: autoCover.coverThumb,
                  coverType: autoCover.coverType,
                  coverCustom: false,
                  updatedAt: now,
              }
            : project
    ));
    return await saveProjectsIndex(updated);
};

export const exportProjectAsWorkflow = async (project: ProjectMeta): Promise<boolean> => {
    const snapshot = await loadProjectSnapshot(project.id);
    const safeSnapshot = snapshot || {
        nodes: [],
        connections: [],
        transform: { x: 0, y: 0, k: 1 },
        canvasBg: '#0B0C0E',
        deletedNodes: [],
        updatedAt: project.updatedAt,
    };
    return downloadWorkflowSnapshot(
        {
            nodes: safeSnapshot.nodes,
            connections: safeSnapshot.connections,
            transform: safeSnapshot.transform,
            deletedNodes: safeSnapshot.deletedNodes,
        },
        project.name,
    );
};

export const importWorkflowFileAsProject = async (file: File, defaultBg?: string): Promise<ProjectMeta> => {
    const rawText = await file.text();
    const parsed = parseWorkflowFileContent(rawText);
    const baseName = file.name.replace(/\.(aistudio-flow|json)$/i, '').trim() || '导入的项目';

    return await createProject({
        name: baseName,
        description: '从工作流文件导入',
        defaultBg,
        initialSnapshot: {
            nodes: parsed.nodes,
            connections: parsed.connections,
            deletedNodes: parsed.deletedNodes,
            transform: parsed.transform || { x: 0, y: 0, k: 1 },
            canvasBg: defaultBg || '#0B0C0E',
        },
    });
};
