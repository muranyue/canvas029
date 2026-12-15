import type { ModelConfig } from './types';
import { constructUrl } from './network';
import { formatYuan, type VideoPriceEstimate } from './video/pricing';
import { SD25_FALLBACK_MODEL_ID, SD25_MF_MODEL_ID, SD25_TR_MODEL_ID } from './video/sd25';
import { parseHappyWanDurationSeconds, resolveHappyWanEffectiveModelId } from './video/happywan';

export interface LivePriceTier {
    tier?: string;
    resolution?: string;
    quality?: string;
    mode?: string;
    fps?: number;
    speed?: string;
    video_reference?: boolean;
    unit: 'per_request' | 'per_second';
    price: number;
}

export interface LivePricingDetail {
    currency: 'CNY' | string;
    price_source: 'group' | 'personal' | string;
    billing_type: 'per_request' | 'per_second' | 'per_million_tokens' | string;
    status: 'ready' | 'dynamic' | string;
    unit_price?: number;
    reference_video_billing?: string;
    tiers?: LivePriceTier[];
    input_per_million?: number;
    output_per_million?: number;
    cached_input_per_million?: number;
    cache_write_per_million?: number;
    cache_write_1h_per_million?: number;
}

export interface LiveModelPricingItem {
    model: string;
    capability: string;
    capabilities?: string[];
    description?: string;
    tags?: string;
    pricing: LivePricingDetail;
    endpoints?: {
        submit_path?: string;
        edit_path?: string;
        poll_path?: string;
        result_path?: string;
        public_endpoints?: string[];
        supported_endpoint_types?: string[];
    };
    parameters?: string[];
    controls?: Record<string, any>;
    health?: {
        status?: string;
        success_rate?: number | null;
    };
}

export interface LivePricingCatalogResponse {
    object: 'list' | string;
    currency: string;
    group: string;
    data: LiveModelPricingItem[];
}

export interface LiveBalanceResponse {
    balance: number;
    currency: string;
}

export interface LivePriceEstimateResult extends VideoPriceEstimate {
    isLive: true;
    priceSource: string;
    billingType: string;
    liveModel: string;
    group?: string | null;
}

const LIVE_PRICING_TTL_MS = 5 * 60 * 1000;
const UNSUPPORTED_TTL_MS = 60 * 1000;
const FETCH_TIMEOUT_MS = 10_000;

interface CachedModelEntry {
    item: LiveModelPricingItem | null;
    fetchedAt: number;
    group: string | null;
}

interface CachedCatalogEntry {
    response: LivePricingCatalogResponse;
    fetchedAt: number;
}

const catalogCache = new Map<string, CachedCatalogEntry>();
const modelCache = new Map<string, CachedModelEntry>();
const inFlightCatalog = new Map<string, Promise<LivePricingCatalogResponse>>();
const inFlightModel = new Map<string, Promise<LiveModelPricingItem | null>>();
const unsupportedBaseUrls = new Map<string, number>();

const normalizeBaseUrl = (baseUrl: string): string =>
    String(baseUrl || '').trim().replace(/\/+$/, '');

const fingerprintKey = (apiKey: string): string => {
    const raw = String(apiKey || '').trim();
    let hash = 0x811c9dc5;
    for (let i = 0; i < raw.length; i++) {
        hash ^= raw.charCodeAt(i);
        hash = Math.imul(hash, 0x01000193);
    }
    return (hash >>> 0).toString(16);
};

const makeAuthScope = (baseUrl: string, apiKey: string): string =>
    `${normalizeBaseUrl(baseUrl)}::${fingerprintKey(apiKey)}`;

const makeModelCacheKey = (baseUrl: string, apiKey: string, modelId: string): string =>
    `${makeAuthScope(baseUrl, apiKey)}::${String(modelId || '').trim()}`;

const emitLivePricingUpdated = (): void => {
    if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('livePricingUpdated'));
    }
};

const isBaseUrlMarkedUnsupported = (baseUrl: string): boolean => {
    const key = normalizeBaseUrl(baseUrl);
    const ts = unsupportedBaseUrls.get(key);
    if (!ts) return false;
    if (Date.now() - ts > UNSUPPORTED_TTL_MS) {
        unsupportedBaseUrls.delete(key);
        return false;
    }
    return true;
};

const fetchJsonWithAuth = async (url: string, apiKey: string): Promise<{ status: number; data: any }> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    try {
        const response = await fetch(url, {
            method: 'GET',
            headers: {
                Authorization: `Bearer ${apiKey.trim()}`,
                Accept: 'application/json',
            },
            credentials: 'omit',
            signal: controller.signal,
        });
        const rawText = await response.text();
        let data: any = {};
        if (rawText.trim()) {
            try {
                data = JSON.parse(rawText);
            } catch {
                data = { rawText: rawText.slice(0, 240) };
            }
        }
        return { status: response.status, data };
    } finally {
        clearTimeout(timer);
    }
};

export const getCachedLiveModelPricing = (
    baseUrl: string,
    apiKey: string,
    modelId: string,
): LiveModelPricingItem | null => {
    if (!baseUrl || !apiKey || !modelId) return null;
    const entry = modelCache.get(makeModelCacheKey(baseUrl, apiKey, modelId));
    if (!entry) return null;
    if (Date.now() - entry.fetchedAt > LIVE_PRICING_TTL_MS) return null;
    return entry.item;
};

export const getCachedLiveCatalogGroup = (
    baseUrl: string,
    apiKey: string,
    modelId?: string,
): string | null => {
    if (!baseUrl || !apiKey) return null;
    if (modelId) {
        const entry = modelCache.get(makeModelCacheKey(baseUrl, apiKey, modelId));
        if (entry?.group) return entry.group;
    }
    const scope = makeAuthScope(baseUrl, apiKey);
    for (const [key, entry] of catalogCache.entries()) {
        if (key.startsWith(`${scope}::`) && Date.now() - entry.fetchedAt <= LIVE_PRICING_TTL_MS) {
            return entry.response.group || null;
        }
    }
    return null;
};

export const fetchLivePricingCatalog = async (
    baseUrl: string,
    apiKey: string,
    options?: {
        capability?: 'video' | 'image' | 'text' | 'audio';
        model?: string;
        forceRefresh?: boolean;
    },
): Promise<LivePricingCatalogResponse> => {
    const cleanBase = normalizeBaseUrl(baseUrl);
    const cleanKey = String(apiKey || '').trim();
    if (!cleanBase || !cleanKey) {
        throw new Error('Base URL and API Key are required to fetch live pricing.');
    }

    if (!options?.forceRefresh && isBaseUrlMarkedUnsupported(cleanBase)) {
        throw new Error('Provider does not expose /v1/pricing.');
    }

    const cap = options?.capability ? String(options.capability).trim().toLowerCase() : '';
    const modelFilter = options?.model ? String(options.model).trim() : '';
    const cacheKey = `${makeAuthScope(cleanBase, cleanKey)}::${cap || 'all'}::${modelFilter || '*'}`;

    if (!options?.forceRefresh) {
        const cached = catalogCache.get(cacheKey);
        if (cached && Date.now() - cached.fetchedAt <= LIVE_PRICING_TTL_MS) {
            return cached.response;
        }
        const pending = inFlightCatalog.get(cacheKey);
        if (pending) return pending;
    }

    const query = new URLSearchParams();
    if (cap) query.set('capability', cap);
    if (modelFilter) query.set('model', modelFilter);
    const endpoint = query.toString() ? `/v1/pricing?${query.toString()}` : '/v1/pricing';
    const url = constructUrl(cleanBase, endpoint);

    const requestPromise = (async () => {
        const { status, data } = await fetchJsonWithAuth(url, cleanKey);
        if (status === 404 || status === 405) {
            if (!modelFilter) {
                unsupportedBaseUrls.set(cleanBase, Date.now());
            }
            const errMsg = data?.error?.message || data?.message || `Pricing endpoint returned HTTP ${status}.`;
            throw new Error(errMsg);
        }
        if (status === 401 || status === 403) {
            const errMsg = data?.error?.message || data?.message || 'API Key 鉴权失败或无权访问 /v1/pricing';
            throw new Error(errMsg);
        }
        if (status < 200 || status >= 300 || !Array.isArray(data?.data)) {
            const errMsg = data?.error?.message || data?.message || `Unexpected /v1/pricing response (HTTP ${status}).`;
            throw new Error(errMsg);
        }

        const normalized: LivePricingCatalogResponse = {
            object: data.object || 'list',
            currency: data.currency || 'CNY',
            group: data.group || '',
            data: data.data as LiveModelPricingItem[],
        };

        const now = Date.now();
        catalogCache.set(cacheKey, { response: normalized, fetchedAt: now });
        for (const item of normalized.data) {
            if (!item?.model) continue;
            modelCache.set(makeModelCacheKey(cleanBase, cleanKey, item.model), {
                item,
                fetchedAt: now,
                group: normalized.group || null,
            });
        }
        emitLivePricingUpdated();
        return normalized;
    })();

    inFlightCatalog.set(cacheKey, requestPromise);
    try {
        return await requestPromise;
    } finally {
        if (inFlightCatalog.get(cacheKey) === requestPromise) {
            inFlightCatalog.delete(cacheKey);
        }
    }
};

export const fetchLiveSingleModelPricing = async (
    baseUrl: string,
    apiKey: string,
    modelId: string,
    options?: {
        capability?: string;
        forceRefresh?: boolean;
    },
): Promise<{ item: LiveModelPricingItem | null; group: string | null }> => {
    const cleanBase = normalizeBaseUrl(baseUrl);
    const cleanKey = String(apiKey || '').trim();
    const cleanModelId = String(modelId || '').trim();
    if (!cleanBase || !cleanKey || !cleanModelId) {
        throw new Error('Base URL, API Key, and modelId are required.');
    }

    if (!options?.forceRefresh && isBaseUrlMarkedUnsupported(cleanBase)) {
        return { item: null, group: null };
    }

    const key = makeModelCacheKey(cleanBase, cleanKey, cleanModelId);
    if (!options?.forceRefresh) {
        const cached = modelCache.get(key);
        if (cached && Date.now() - cached.fetchedAt <= LIVE_PRICING_TTL_MS) {
            return { item: cached.item, group: cached.group };
        }
        const pending = inFlightModel.get(key);
        if (pending) {
            const item = await pending;
            const latest = modelCache.get(key);
            return { item, group: latest?.group || null };
        }
    }

    const encodedModel = cleanModelId
        .split('/')
        .map((segment) => encodeURIComponent(segment))
        .join('/');
    const cap = options?.capability ? String(options.capability).trim().toLowerCase() : '';
    const endpoint = cap
        ? `/v1/pricing/${encodedModel}?capability=${encodeURIComponent(cap)}`
        : `/v1/pricing/${encodedModel}`;
    const url = constructUrl(cleanBase, endpoint);

    const requestPromise = (async (): Promise<LiveModelPricingItem | null> => {
        const { status, data } = await fetchJsonWithAuth(url, cleanKey);
        const now = Date.now();
        if (status === 404) {
            modelCache.set(key, { item: null, fetchedAt: now, group: null });
            emitLivePricingUpdated();
            return null;
        }
        if (status === 405) {
            unsupportedBaseUrls.set(cleanBase, now);
            return null;
        }
        if (status === 401 || status === 403) {
            const errMsg = data?.error?.message || data?.message || 'API Key 鉴权失败';
            throw new Error(errMsg);
        }
        if (status < 200 || status >= 300 || !data?.model || !data?.pricing) {
            const errMsg = data?.error?.message || data?.message || `Failed to fetch pricing for ${cleanModelId} (HTTP ${status}).`;
            throw new Error(errMsg);
        }

        const item: LiveModelPricingItem = {
            model: data.model,
            capability: data.capability,
            capabilities: data.capabilities,
            description: data.description,
            tags: data.tags,
            pricing: data.pricing,
            endpoints: data.endpoints,
            parameters: data.parameters,
            controls: data.controls,
            health: data.health,
        };
        const group = typeof data.group === 'string' ? data.group : null;
        modelCache.set(key, { item, fetchedAt: now, group });
        emitLivePricingUpdated();
        return item;
    })();

    inFlightModel.set(key, requestPromise);
    try {
        const item = await requestPromise;
        const latest = modelCache.get(key);
        return { item, group: latest?.group || null };
    } finally {
        if (inFlightModel.get(key) === requestPromise) {
            inFlightModel.delete(key);
        }
    }
};

export const fetchLiveBalance = async (
    baseUrl: string,
    apiKey: string,
): Promise<LiveBalanceResponse> => {
    const cleanBase = normalizeBaseUrl(baseUrl);
    const cleanKey = String(apiKey || '').trim();
    if (!cleanBase || !cleanKey) {
        throw new Error('Base URL and API Key are required to fetch balance.');
    }

    const url = constructUrl(cleanBase, '/v1/balance');
    const { status, data } = await fetchJsonWithAuth(url, cleanKey);
    if (status === 401 || status === 403) {
        throw new Error(data?.error?.message || data?.message || 'API Key 鉴权失败，无法查询余额');
    }
    if (status < 200 || status >= 300 || typeof data?.balance !== 'number') {
        throw new Error(data?.error?.message || data?.message || `Balance endpoint unavailable (HTTP ${status}).`);
    }

    return {
        balance: data.balance,
        currency: String(data.currency || 'CNY'),
    };
};

export const resolveEffectivePricingModelId = (
    modelName: string,
    modelConfig: Pick<ModelConfig, 'modelId' | 'fallbackEnabled'>,
    options?: {
        duration?: string;
        hasVideoInput?: boolean;
    },
): string => {
    const configuredId = String(modelConfig?.modelId || '').trim();
    if (modelName === 'HappyWan') {
        return resolveHappyWanEffectiveModelId(configuredId, options?.duration);
    }
    if (modelName === 'SD 2.5') {
        const isFallback = configuredId === SD25_FALLBACK_MODEL_ID;
        const isMf = configuredId === SD25_MF_MODEL_ID;
        const isTr = configuredId === SD25_TR_MODEL_ID;
        if (!isFallback && !isMf && !isTr && options?.hasVideoInput && modelConfig?.fallbackEnabled !== false) {
            return SD25_FALLBACK_MODEL_ID;
        }
    }
    return configuredId;
};

const normalizeToken = (val?: string): string => String(val || '').trim().toLowerCase();

const selectMatchingTier = (
    tiers: LivePriceTier[],
    params: { resolution?: string; quality?: string; hasVideoInput?: boolean },
): LivePriceTier | null => {
    if (!Array.isArray(tiers) || tiers.length === 0) return null;

    const targetRes = normalizeToken(params.resolution);
    const targetQuality = normalizeToken(params.quality);
    const targetVideoRef = Boolean(params.hasVideoInput);
    const hasVideoRefSplit = tiers.some((t) => typeof t.video_reference === 'boolean');

    let bestTier: LivePriceTier | null = null;
    let bestScore = -1;

    for (const tier of tiers) {
        if (typeof tier.price !== 'number' || !Number.isFinite(tier.price)) continue;
        let score = 0;

        if (hasVideoRefSplit && typeof tier.video_reference === 'boolean') {
            if (tier.video_reference === targetVideoRef) score += 8;
            else continue;
        }

        const tierRes = normalizeToken(tier.resolution);
        const tierLabel = normalizeToken(tier.tier);
        if (targetRes) {
            if (tierRes && tierRes === targetRes) {
                score += 10;
            } else if (!tierRes && tierLabel && tierLabel.includes(targetRes)) {
                score += 6;
            }
        }

        const tierQuality = normalizeToken(tier.quality);
        if (targetQuality) {
            if (tierQuality && tierQuality === targetQuality) {
                score += 5;
            } else if (!tierQuality && tierLabel && tierLabel.includes(targetQuality)) {
                score += 3;
            }
        }

        if (score > bestScore) {
            bestScore = score;
            bestTier = tier;
        }
    }

    if (bestTier) return bestTier;
    return tiers.find((t) => typeof t.price === 'number' && Number.isFinite(t.price)) || null;
};

const parseDurationSeconds = (duration?: string, fallback = 5): number => {
    if (!duration) return fallback;
    const match = String(duration).match(/(\d+(?:\.\d+)?)/);
    if (!match) return fallback;
    const num = Number(match[1]);
    return Number.isFinite(num) && num > 0 ? num : fallback;
};

export const computeLivePriceEstimate = (
    item: LiveModelPricingItem | null | undefined,
    params: {
        resolution?: string;
        duration?: string;
        quality?: string;
        count?: number;
        hasVideoInput?: boolean;
        totalRefVideoSeconds?: number | null;
        group?: string | null;
    },
): LivePriceEstimateResult | null => {
    if (!item?.pricing) return null;
    const { pricing } = item;
    if (pricing.billing_type === 'per_million_tokens') return null;

    const safeCount = Math.max(1, Math.floor(Number(params.count) || 1));
    const hasVideoInput = Boolean(params.hasVideoInput);
    const tiers = Array.isArray(pricing.tiers) ? pricing.tiers : [];
    const matchedTier = selectMatchingTier(tiers, {
        resolution: params.resolution,
        quality: params.quality,
        hasVideoInput,
    });

    const baseRate = matchedTier ? matchedTier.price : pricing.unit_price;
    if (typeof baseRate !== 'number' || !Number.isFinite(baseRate)) {
        return null;
    }

    const billingUnit = matchedTier?.unit || (pricing.billing_type === 'per_second' ? 'per_second' : 'per_request');
    const refRule = normalizeToken(pricing.reference_video_billing);
    const tierAlreadyAccountedVideoRef = matchedTier?.video_reference === true;

    let unitPrice = baseRate;
    let hasApproxVideoSurcharge = false;
    let formulaText = '';

    const resTag = matchedTier?.resolution || params.resolution || '';
    const qualityTag = matchedTier?.quality || params.quality || '';
    const specParts = [resTag, qualityTag].filter(Boolean).join(' · ');

    if (billingUnit === 'per_second') {
        const durationSec = item.model.toLowerCase().includes('happywan')
            ? parseHappyWanDurationSeconds(params.duration, 5)
            : parseDurationSeconds(params.duration, 5);

        if (!hasVideoInput) {
            unitPrice = durationSec * baseRate;
            formulaText = `${durationSec}s × ¥${formatYuan(baseRate)}/s`;
        } else if (refRule.includes('double') && !tierAlreadyAccountedVideoRef) {
            const doubledRate = baseRate * 2;
            unitPrice = durationSec * doubledRate;
            formulaText = `${durationSec}s × ¥${formatYuan(doubledRate)}/s（含参考视频 ×2）`;
        } else if (refRule.includes('ceil') || refRule.includes('round') || refRule.includes('seconds')) {
            const refSec = params.totalRefVideoSeconds;
            if (typeof refSec === 'number' && Number.isFinite(refSec) && refSec > 0) {
                const billedRefSec = refRule.includes('round') ? Math.round(refSec) : Math.ceil(refSec);
                unitPrice = (durationSec + billedRefSec) * baseRate;
                formulaText = `(${durationSec}s + 参考视频 ${billedRefSec}s) × ¥${formatYuan(baseRate)}/s`;
            } else {
                unitPrice = durationSec * baseRate;
                hasApproxVideoSurcharge = true;
                formulaText = `${durationSec}s × ¥${formatYuan(baseRate)}/s + 参考视频按秒加收`;
            }
        } else {
            unitPrice = durationSec * baseRate;
            formulaText = `${durationSec}s × ¥${formatYuan(baseRate)}/s`;
        }
    } else {
        if (hasVideoInput && refRule.includes('double') && !tierAlreadyAccountedVideoRef) {
            unitPrice = baseRate * 2;
            formulaText = `¥${formatYuan(unitPrice)}/次（含参考视频 ×2）`;
        } else if (
            hasVideoInput &&
            refRule &&
            !refRule.includes('none') &&
            !refRule.includes('free') &&
            !tierAlreadyAccountedVideoRef
        ) {
            hasApproxVideoSurcharge = true;
            formulaText = `¥${formatYuan(baseRate)}/次 + 参考视频加收`;
        } else {
            formulaText = `¥${formatYuan(unitPrice)}/次`;
        }
    }

    const totalPrice = unitPrice * safeCount;
    const formattedTotal = formatYuan(totalPrice);
    const displayText = `¥${formattedTotal}${hasApproxVideoSurcharge ? '+' : ''}`;
    const sourceLabel = pricing.price_source === 'personal' ? '个人专价' : '分组实时价';
    const countSuffix = safeCount > 1 ? ` × ${safeCount} = ${displayText}` : '';
    const specSuffix = specParts ? ` · ${specParts}` : '';
    const groupSuffix = params.group ? ` [${params.group}]` : '';
    const tooltip = `上游${sourceLabel}${groupSuffix}：${item.model}${specSuffix} · ${formulaText}${countSuffix}（来自 /v1/pricing，点击刷新）`;

    return {
        unitPrice,
        totalPrice,
        displayText,
        tooltip,
        ...(hasApproxVideoSurcharge ? { hasApproxVideoSurcharge: true } : {}),
        isLive: true,
        priceSource: pricing.price_source || 'group',
        billingType: billingUnit,
        liveModel: item.model,
        group: params.group || null,
    };
};

export const formatLivePricingSummary = (item: LiveModelPricingItem | null | undefined): string => {
    if (!item?.pricing) return '';
    const { pricing } = item;

    if (pricing.status === 'dynamic' && !pricing.unit_price && (!pricing.tiers || pricing.tiers.length === 0)) {
        return '动态报价';
    }

    if (Array.isArray(pricing.tiers) && pricing.tiers.length > 0) {
        const primaryTiers = pricing.tiers.filter((t) => t.video_reference !== true);
        const displayTiers = (primaryTiers.length > 0 ? primaryTiers : pricing.tiers).slice(0, 4);
        const parts = displayTiers.map((tier) => {
            const label = tier.resolution || tier.tier || tier.quality || tier.mode || '';
            const suffix = tier.unit === 'per_second' ? '/s' : '/次';
            return label ? `${label} ¥${formatYuan(tier.price)}${suffix}` : `¥${formatYuan(tier.price)}${suffix}`;
        });
        const suffixMore = primaryTiers.length > 4 ? ' …' : '';
        return `${parts.join(' · ')}${suffixMore}`;
    }

    if (typeof pricing.unit_price === 'number' && Number.isFinite(pricing.unit_price)) {
        const suffix = pricing.billing_type === 'per_second' ? '/s' : '/次';
        return `¥${formatYuan(pricing.unit_price)}${suffix}`;
    }

    if (typeof pricing.input_per_million === 'number' && typeof pricing.output_per_million === 'number') {
        return `输入 ¥${formatYuan(pricing.input_per_million)} / 输出 ¥${formatYuan(pricing.output_per_million)} (百万Token)`;
    }

    return '已上架';
};
