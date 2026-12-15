import { CanvasTransform, Connection, NodeData } from '../types';

// Serialize each graph item separately so a large canvas does not exceed the
// JavaScript maximum string length while building one monolithic JSON string.
export const serializeJsonArrayParts = <T,>(items: T[], label: string): BlobPart[] => {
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

export const serializeJsonObjectParts = (object: Record<string, string>, label: string): BlobPart[] => {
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

export const createWorkflowMediaSerializer = (nodes: NodeData[], deletedNodes: NodeData[]) => {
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
        // File objects and transient background poll state cannot be exported safely.
        delete serialized.audioFile;
        delete serialized.pendingTask;
        serialized.isLoading = false;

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

export const restoreWorkflowMedia = (items: unknown, media: unknown): NodeData[] => {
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
        delete node.pendingTask;
        node.isLoading = false;
        for (const field of WORKFLOW_MEDIA_FIELDS) {
            const value = node[field];
            if (isWorkflowMediaRef(value)) node[field] = resolve(value);
            else if (Array.isArray(value)) node[field] = value.map(resolve);
        }
        return node as unknown as NodeData;
    });
};

export interface WorkflowSnapshotPayload {
    nodes: NodeData[];
    connections: Connection[];
    transform: CanvasTransform;
    deletedNodes: NodeData[];
}

const sanitizeWorkflowFileBaseName = (name?: string): string => {
    const cleaned = String(name || '')
        .replace(/[\\/:*?"<>|]/g, '_')
        .trim();
    return cleaned || 'workflow';
};

export const downloadWorkflowSnapshot = (
    snapshot: WorkflowSnapshotPayload,
    fileBaseName?: string,
): boolean => {
    let stage = 'prepare workflow data';
    try {
        const mediaData = createWorkflowMediaSerializer(snapshot.nodes, snapshot.deletedNodes);
        stage = 'serialize workflow data';
        const workflowParts: BlobPart[] = ['{"nodes":'];
        workflowParts.push(...serializeJsonArrayParts(mediaData.nodes, 'nodes'));
        workflowParts.push(',"connections":');
        workflowParts.push(...serializeJsonArrayParts(snapshot.connections, 'connections'));
        workflowParts.push(',"transform":');
        workflowParts.push(JSON.stringify(snapshot.transform));
        workflowParts.push(',"deletedNodes":');
        workflowParts.push(...serializeJsonArrayParts(mediaData.deletedNodes, 'deletedNodes'));
        workflowParts.push(',"media":');
        workflowParts.push(...serializeJsonObjectParts(mediaData.media, 'media'));
        workflowParts.push(',"version":"1.2"}');

        stage = 'create download file';
        const blob = new Blob(workflowParts, { type: 'application/json' });

        // Keep the Blob URL alive briefly so browsers can begin the download before cleanup.
        stage = 'create download URL';
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = `${sanitizeWorkflowFileBaseName(fileBaseName)}-${Date.now()}.aistudio-flow`;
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
        console.error('Failed to save workflow', {
            stage,
            error,
            nodeCount: snapshot.nodes.length,
            connectionCount: snapshot.connections.length,
        });
        alert(`Failed to save workflow during ${stage}: ${detail}. The canvas was not cleared.`);
        return false;
    }
};

export const parseWorkflowFileContent = (rawText: string): {
    nodes: NodeData[];
    connections: Connection[];
    deletedNodes: NodeData[];
    transform?: CanvasTransform;
} => {
    const data = JSON.parse(rawText);
    if (!data || !Array.isArray(data.nodes) || !Array.isArray(data.connections)) {
        throw new Error('Invalid workflow file: missing nodes or connections.');
    }

    return {
        nodes: restoreWorkflowMedia(data.nodes, data.media),
        connections: data.connections as Connection[],
        // Workflows saved before history support intentionally open with an empty history.
        deletedNodes: restoreWorkflowMedia(data.deletedNodes, data.media),
        transform: data.transform && typeof data.transform === 'object' ? data.transform as CanvasTransform : undefined,
    };
};
