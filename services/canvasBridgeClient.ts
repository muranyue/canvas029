import { NodeData } from '../types';
import { MODEL_REGISTRY, getModelConfig } from './mode/config';
import { IMAGE_HANDLERS } from './mode/image/configurations';
import { VIDEO_HANDLERS } from './mode/video/configurations';
import { getPublishedImagePriceEstimate, getPublishedVideoPriceEstimate } from './mode/video/pricing';
import {
    computeLivePriceEstimate,
    fetchLiveBalance,
    fetchLivePricingCatalog,
    fetchLiveSingleModelPricing,
    resolveEffectivePricingModelId,
} from './mode/livePricing';

export type BridgeHandler = (params: Record<string, any>) => Promise<any> | any;
export type BridgeHandlerMap = Record<string, BridgeHandler>;

export interface BridgeClientMeta {
    view?: 'launcher' | 'canvas';
    projectId?: string | null;
    projectName?: string | null;
    nodeCount?: number;
    title?: string;
}

const CLIENT_ID_STORAGE_KEY = 'canvas_bridge_client_id';
const LOCAL_HOSTNAMES = new Set(['localhost', '127.0.0.1', '[::1]']);

export const isLocalBridgeEnvironment = (): boolean => {
    if (typeof window === 'undefined') return false;
    return LOCAL_HOSTNAMES.has(window.location.hostname);
};

const getOrCreateClientId = (): string => {
    const fallback = `c_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
    if (typeof window === 'undefined') return fallback;
    try {
        const existing = window.sessionStorage.getItem(CLIENT_ID_STORAGE_KEY);
        if (existing && /^[a-zA-Z0-9_-]{4,64}$/.test(existing)) {
            return existing;
        }
        window.sessionStorage.setItem(CLIENT_ID_STORAGE_KEY, fallback);
    } catch {
        // Ignore sessionStorage restrictions
    }
    return fallback;
};

export const summarizeMediaValue = (value: unknown, includeMediaData = false): unknown => {
    if (typeof value !== 'string') return value;
    if (includeMediaData) return value;
    if (!value.startsWith('data:')) return value;

    const commaIndex = value.indexOf(',');
    if (commaIndex < 0) return '[inline data]';
    const header = value.slice(5, commaIndex) || 'application/octet-stream';
    const payloadLength = value.length - commaIndex - 1;
    const approxBytes = Math.round((payloadLength * 3) / 4);
    const approxKb = Math.max(1, Math.round(approxBytes / 1024));
    return `[inline data:${header}, ~${approxKb}KB]`;
};

export const serializeNodeForBridge = (node: NodeData, includeMediaData = false): Record<string, any> => {
    const serialized: Record<string, any> = {};
    for (const [key, val] of Object.entries(node)) {
        if (key === 'audioFile') continue;
        if (
            key === 'imageSrc' ||
            key === 'originalImageSrc' ||
            key === 'videoSrc' ||
            key === 'audioSrc'
        ) {
            serialized[key] = summarizeMediaValue(val, includeMediaData);
            continue;
        }
        if (key === 'outputArtifacts' || key === 'outputOriginalArtifacts') {
            serialized[key] = Array.isArray(val)
                ? val.map((item) => summarizeMediaValue(item, includeMediaData))
                : val;
            continue;
        }
        serialized[key] = val;
    }

    serialized.hasImage = Boolean(node.originalImageSrc || node.imageSrc);
    serialized.hasVideo = Boolean(node.videoSrc);
    serialized.hasAudio = Boolean(node.audioSrc || node.audioFile);
    serialized.artifactCount = Array.isArray(node.outputArtifacts) ? node.outputArtifacts.length : 0;
    return serialized;
};

export const dataUrlToFile = (dataUrl: string, fileName: string, explicitMimeType?: string): File => {
    const match = dataUrl.match(/^data:([^;,]+)?(?:;charset=[^;,]+)?(;base64)?,(.*)$/is);
    if (!match) {
        throw new Error('Invalid data URL provided for file conversion.');
    }
    const mimeType = explicitMimeType || match[1] || 'application/octet-stream';
    const isBase64 = Boolean(match[2]);
    const rawData = match[3] || '';

    let bytes: Uint8Array;
    if (isBase64) {
        const binary = atob(rawData);
        bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) {
            bytes[i] = binary.charCodeAt(i);
        }
    } else {
        bytes = new TextEncoder().encode(decodeURIComponent(rawData));
    }

    return new File([bytes], fileName || 'upload.bin', { type: mimeType });
};

export const buildModelsCatalog = (category?: string) => {
    const filter = typeof category === 'string' ? category.trim().toUpperCase() : '';
    const models = Object.entries(MODEL_REGISTRY)
        .filter(([, def]) => !filter || def.category === filter)
        .map(([name, def]) => {
            const cfg = getModelConfig(name);
            const handler = def.category === 'IMAGE' ? IMAGE_HANDLERS[name] : VIDEO_HANDLERS[name];
            return {
                name,
                displayName: def.name,
                category: def.category,
                modelId: cfg.modelId || def.id,
                configured: Boolean(cfg.key),
                rules: handler?.rules || null,
            };
        });

    return {
        count: models.length,
        models,
    };
};

const findRelayAuthConfig = (preferredModelName?: string): { model: string; baseUrl: string; key: string } | null => {
    const preferred = String(preferredModelName || '').trim();
    if (preferred) {
        const cfg = getModelConfig(preferred);
        if (cfg.baseUrl?.trim() && cfg.key?.trim()) {
            return { model: preferred, baseUrl: cfg.baseUrl.trim(), key: cfg.key.trim() };
        }
    }

    const priorityNames = ['HappyWan', 'SD 2.5', 'SD 2.0', 'Seedream 5.5', 'HappyWan Prime', 'SD 2.5 Fast', 'SD 2.0 Fast'];
    const allNames = Array.from(new Set([...priorityNames, ...Object.keys(MODEL_REGISTRY)]));

    for (const name of allNames) {
        const cfg = getModelConfig(name);
        if (cfg.baseUrl?.trim() && cfg.key?.trim() && /maxforai\.top/i.test(cfg.baseUrl)) {
            return { model: name, baseUrl: cfg.baseUrl.trim(), key: cfg.key.trim() };
        }
    }

    for (const name of allNames) {
        const cfg = getModelConfig(name);
        if (cfg.baseUrl?.trim() && cfg.key?.trim()) {
            return { model: name, baseUrl: cfg.baseUrl.trim(), key: cfg.key.trim() };
        }
    }

    return null;
};

export const estimateModelPriceForBridge = async (params: Record<string, any>) => {
    const modelName = String(params.model || params.modelName || '').trim();
    if (!modelName) {
        throw new Error('model is required.');
    }

    const resolution = params.resolution !== undefined ? String(params.resolution).trim() : undefined;
    const duration = params.duration !== undefined ? String(params.duration).trim() : undefined;
    const quality = params.quality !== undefined ? String(params.quality).trim() : undefined;
    const count =
        params.count !== undefined && Number.isFinite(Number(params.count))
            ? Math.max(1, Math.floor(Number(params.count)))
            : 1;
    const refVideoSeconds =
        params.refVideoSeconds !== undefined && Number.isFinite(Number(params.refVideoSeconds))
            ? Math.max(0, Number(params.refVideoSeconds))
            : null;
    const hasVideoInput =
        Boolean(params.hasVideoInput) || (typeof refVideoSeconds === 'number' && refVideoSeconds > 0);
    const routeOverride =
        typeof params.routeModelId === 'string' && params.routeModelId.trim()
            ? params.routeModelId.trim()
            : undefined;
    const useLive = params.live !== false;
    const forceRefresh = Boolean(params.forceRefresh);

    const activeCfg = getModelConfig(modelName);
    const sd20Cfg = getModelConfig('SD 2.0');
    const sd25Cfg = getModelConfig('SD 2.5');
    const happyWanCfg = getModelConfig('HappyWan');
    const def = MODEL_REGISTRY[modelName];

    const effectiveRouteModelId = resolveEffectivePricingModelId(
        modelName,
        {
            modelId: routeOverride || activeCfg.modelId || def?.id || modelName,
            fallbackEnabled: activeCfg.fallbackEnabled,
        },
        { duration, hasVideoInput },
    );

    let liveItem = null;
    let liveGroup: string | null = null;
    let liveError: string | undefined;

    if (useLive) {
        const auth =
            activeCfg.baseUrl?.trim() && activeCfg.key?.trim()
                ? { baseUrl: activeCfg.baseUrl.trim(), key: activeCfg.key.trim() }
                : findRelayAuthConfig();
        if (auth) {
            try {
                const liveRes = await fetchLiveSingleModelPricing(auth.baseUrl, auth.key, effectiveRouteModelId, {
                    capability: def?.category === 'IMAGE' ? 'image' : def?.category === 'VIDEO' ? 'video' : undefined,
                    forceRefresh,
                });
                liveItem = liveRes.item;
                liveGroup = liveRes.group;
            } catch (err) {
                liveError = err instanceof Error ? err.message : String(err || 'Live pricing lookup failed.');
            }
        }
    }

    const liveEstimate = computeLivePriceEstimate(liveItem, {
        resolution,
        duration,
        quality,
        count,
        hasVideoInput,
        totalRefVideoSeconds: refVideoSeconds,
        group: liveGroup,
    });

    let estimate: any = liveEstimate;
    let source: 'live' | 'static_fallback' | 'none' = liveEstimate ? 'live' : 'none';

    if (!estimate) {
        if (def?.category === 'IMAGE') {
            estimate = getPublishedImagePriceEstimate(modelName, count);
        } else {
            estimate = getPublishedVideoPriceEstimate({
                modelName,
                resolution,
                duration,
                count,
                hasVideoInput,
                totalRefVideoSeconds: refVideoSeconds,
                sd20ModelId: modelName === 'SD 2.0' && routeOverride ? routeOverride : sd20Cfg.modelId,
                sd25ModelId: modelName === 'SD 2.5' && routeOverride ? routeOverride : sd25Cfg.modelId,
                sd25FallbackEnabled: sd25Cfg.fallbackEnabled,
                happyWanModelId: modelName === 'HappyWan' && routeOverride ? routeOverride : happyWanCfg.modelId,
            });
            if (!estimate && !def) {
                estimate = getPublishedImagePriceEstimate(modelName, count);
            }
        }
        if (estimate) {
            source = 'static_fallback';
        }
    }

    return {
        model: modelName,
        category: def?.category || liveItem?.capability?.toUpperCase() || null,
        routeModelId: effectiveRouteModelId || null,
        source,
        ...(liveGroup ? { group: liveGroup } : {}),
        params: {
            ...(resolution ? { resolution } : {}),
            ...(duration ? { duration } : {}),
            ...(quality ? { quality } : {}),
            count,
            hasVideoInput,
            ...(refVideoSeconds !== null ? { refVideoSeconds } : {}),
        },
        priced: Boolean(estimate),
        estimate,
        ...(liveItem ? { livePricing: liveItem.pricing, health: liveItem.health } : {}),
        ...(liveError && source !== 'live' ? { liveError } : {}),
        ...(!estimate
            ? { message: `No live or static reference price available for model "${modelName}" (${effectiveRouteModelId}).` }
            : {}),
    };
};

export const fetchLivePricingForBridge = async (params: Record<string, any>) => {
    const auth = findRelayAuthConfig(params.modelForAuth || params.model);
    if (!auth) {
        throw new Error('No configured API Key found in browser settings. Configure a model API Key first.');
    }

    const capabilityRaw = typeof params.capability === 'string' ? params.capability.trim().toLowerCase() : '';
    const capability = ['video', 'image', 'text', 'audio'].includes(capabilityRaw)
        ? (capabilityRaw as 'video' | 'image' | 'text' | 'audio')
        : undefined;
    const modelFilter = typeof params.model === 'string' && params.model.trim() ? params.model.trim() : undefined;
    const forceRefresh = Boolean(params.forceRefresh);

    const catalog = await fetchLivePricingCatalog(auth.baseUrl, auth.key, {
        capability,
        model: modelFilter,
        forceRefresh,
    });

    return {
        baseUrl: auth.baseUrl,
        authModel: auth.model,
        group: catalog.group,
        currency: catalog.currency,
        count: catalog.data.length,
        data: catalog.data,
    };
};

export const fetchBalanceForBridge = async (params: Record<string, any>) => {
    const auth = findRelayAuthConfig(params.model);
    if (!auth) {
        throw new Error('No configured API Key found in browser settings. Configure a model API Key first.');
    }

    const balance = await fetchLiveBalance(auth.baseUrl, auth.key);
    return {
        model: auth.model,
        baseUrl: auth.baseUrl,
        balance: balance.balance,
        currency: balance.currency,
    };
};

class CanvasBridgeClient {
    private clientId: string = getOrCreateClientId();
    private eventSource: EventSource | null = null;
    private started = false;
    private appHandlers: BridgeHandlerMap = {};
    private canvasHandlers: BridgeHandlerMap = {};
    private meta: BridgeClientMeta = {
        view: 'launcher',
        projectId: null,
        projectName: null,
    };
    private metaFlushTimer: number | null = null;
    private readyState: { projectId: string | null; isHydrated: boolean } = {
        projectId: null,
        isHydrated: false,
    };
    private readyWaiters = new Set<{
        projectId: string;
        resolve: () => void;
    }>();

    getClientId(): string {
        return this.clientId;
    }

    registerAppHandlers(handlers: BridgeHandlerMap): () => void {
        this.appHandlers = { ...handlers };
        return () => {
            this.appHandlers = {};
        };
    }

    registerCanvasHandlers(handlers: BridgeHandlerMap): () => void {
        this.canvasHandlers = { ...handlers };
        return () => {
            this.canvasHandlers = {};
        };
    }

    setCanvasReady(projectId: string | null, isHydrated: boolean): void {
        this.readyState = { projectId, isHydrated };
        if (!projectId || !isHydrated) return;

        for (const waiter of Array.from(this.readyWaiters)) {
            if (waiter.projectId === projectId) {
                this.readyWaiters.delete(waiter);
                waiter.resolve();
            }
        }
    }

    waitForCanvasReady(projectId: string, timeoutMs = 10_000): Promise<void> {
        if (this.readyState.projectId === projectId && this.readyState.isHydrated) {
            return Promise.resolve();
        }
        return new Promise((resolve, reject) => {
            const waiter = {
                projectId,
                resolve: () => {
                    window.clearTimeout(timer);
                    resolve();
                },
            };
            const timer = window.setTimeout(() => {
                this.readyWaiters.delete(waiter);
                reject(new Error(`Timed out waiting for project "${projectId}" canvas to hydrate.`));
            }, timeoutMs);
            this.readyWaiters.add(waiter);
        });
    }

    updateMeta(metaPatch: BridgeClientMeta): void {
        this.meta = {
            ...this.meta,
            ...metaPatch,
            ...(typeof document !== 'undefined' ? { title: document.title } : {}),
        };
        if (!this.started || !isLocalBridgeEnvironment()) return;

        if (this.metaFlushTimer !== null) {
            window.clearTimeout(this.metaFlushTimer);
        }
        this.metaFlushTimer = window.setTimeout(() => {
            this.metaFlushTimer = null;
            void this.postMetaNow();
        }, 50);
    }

    private async postMetaNow(): Promise<void> {
        try {
            await fetch('/__canvas_bridge/meta', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    clientId: this.clientId,
                    meta: this.meta,
                }),
            });
        } catch {
            // Ignore when bridge server is unavailable
        }
    }

    private async postReply(payload: {
        requestId: string;
        ok: boolean;
        result?: any;
        error?: string;
        statusCode?: number;
    }): Promise<void> {
        try {
            await fetch('/__canvas_bridge/reply', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload),
            });
        } catch (err) {
            console.warn('Failed to send bridge reply', err);
        }
    }

    private async handleCommandEvent(rawData: string): Promise<void> {
        let command: { requestId?: string; action?: string; params?: Record<string, any> };
        try {
            command = JSON.parse(rawData);
        } catch {
            return;
        }

        const requestId = String(command?.requestId || '').trim();
        const action = String(command?.action || '').trim();
        const params = command?.params && typeof command.params === 'object' ? command.params : {};
        if (!requestId) return;

        const handler = this.canvasHandlers[action] || this.appHandlers[action];
        if (!handler) {
            await this.postReply({
                requestId,
                ok: false,
                statusCode: 400,
                error:
                    this.meta.view !== 'canvas' && (action.startsWith('node.') || action.startsWith('canvas.') || action.startsWith('workflow.'))
                        ? `Action "${action}" requires an open project canvas. Call project.open or project.create first.`
                        : `Unsupported bridge action: ${action}`,
            });
            return;
        }

        try {
            const result = await handler(params);
            await this.postReply({ requestId, ok: true, result });
        } catch (error: any) {
            await this.postReply({
                requestId,
                ok: false,
                statusCode: 400,
                error: error instanceof Error ? error.message : String(error || 'Bridge command failed.'),
            });
        }
    }

    start(): () => void {
        if (!isLocalBridgeEnvironment()) {
            return () => undefined;
        }
        if (this.started) {
            return () => this.stop();
        }

        this.started = true;
        const query = new URLSearchParams({
            clientId: this.clientId,
            view: this.meta.view || 'launcher',
        });
        if (this.meta.projectId) query.set('projectId', this.meta.projectId);
        if (this.meta.projectName) query.set('projectName', this.meta.projectName);
        if (typeof document !== 'undefined' && document.title) query.set('title', document.title);

        const es = new EventSource(`/__canvas_bridge/events?${query.toString()}`);
        this.eventSource = es;

        es.addEventListener('ready', () => {
            void this.postMetaNow();
        });
        es.addEventListener('open', () => {
            void this.postMetaNow();
        });
        es.addEventListener('command', (event: MessageEvent) => {
            void this.handleCommandEvent(String(event.data || ''));
        });

        return () => this.stop();
    }

    stop(): void {
        this.started = false;
        if (this.metaFlushTimer !== null) {
            window.clearTimeout(this.metaFlushTimer);
            this.metaFlushTimer = null;
        }
        if (this.eventSource) {
            this.eventSource.close();
            this.eventSource = null;
        }
    }
}

export const canvasBridgeClient = new CanvasBridgeClient();
