import type { PendingGenerationTask } from "../../../types";
import { ModelConfig, type OnTaskCreatedCallback, type PollTaskOptions } from "../types";
import { constructUrl, fetchThirdParty } from "../network";
import { isAbortError, sleepWithAbort, throwIfAborted } from "../taskUtils";
import { uploadImageSourceToImgbb } from "./sd2Assets";
import { isTemporaryAudioUrlUsable, uploadAudioToTmpFiles } from "../../tmpFilesAudio";

const SD25_DEFAULT_BASE_URL = "https://maxforai.top";
export const SD20_PRIMARY_MODEL_ID = "MF-seedance-2.0";
export const SD20_HY_MODEL_ID = "HY-Seedance-2.0-720";
const SD20_DEFAULT_MODEL_ID = SD20_PRIMARY_MODEL_ID;
const SD20_FAST_DEFAULT_MODEL_ID = "HJ-seedance-2.0-fast";
export const SD25_PRIMARY_MODEL_ID = "特惠HJ-seedance2.5-";
export const SD25_MF_MODEL_ID = "MF-seedance-2.5";
export const SD25_TR_MODEL_ID = "TR-sd2.5";
export const SD25_AZ_MODEL_ID = "AZ-SD2.5";
export const SD25_FALLBACK_MODEL_ID = "XB-SD2.5-30参";
const SD25_PRIMARY_DEFAULT_MODEL_ID = SD25_PRIMARY_MODEL_ID;
const SD25_FALLBACK_DEFAULT_MODEL_ID = SD25_FALLBACK_MODEL_ID;
const SD25_FAST_DEFAULT_MODEL_ID = "官转sd2.5Flash-条";
const SD25_DEFAULT_CREATE_ENDPOINT = "/v1/videos";
const SD25_DEFAULT_QUERY_ENDPOINT = "/v1/videos/{task_id}";
const SD25_DEFAULT_DOWNLOAD_ENDPOINT = "/v1/v/{task_id}";

const SD25_ALLOWED_RATIOS = new Set(["16:9", "9:16", "1:1", "4:3", "3:4", "21:9"]);
const SD20_HY_ALLOWED_RATIOS = new Set(["16:9", "9:16", "1:1"]);
const SD20_FAST_ALLOWED_RATIOS = new Set(["16:9", "9:16", "4:3", "3:4", "1:1", "21:9", "auto"]);
const SD20_RESOLUTION_MAP: Record<string, string> = {
    "480p": "480p",
    "720p": "720p",
    "1080p": "1080p",
    "4k": "4K",
};
const SD20_FAST_ALLOWED_RESOLUTIONS = new Set(["480p", "720p"]);
const SD25_PRIMARY_ALLOWED_RESOLUTIONS = new Set(["480p", "720p", "1080p"]);
const SD25_FAST_ALLOWED_RESOLUTIONS = new Set(["480p", "720p"]);
const SD20_MAX_PROMPT_LENGTH = 10000;
const SD25_MAX_PROMPT_LENGTH = 20000;
const SD25_MF_MAX_PROMPT_LENGTH = 15000;
const SD25_TR_MAX_PROMPT_LENGTH = 45000;
const SD25_AZ_MAX_PROMPT_LENGTH = 25000;
const SD20_MAX_IMAGES = 9;
const SD20_MAX_VIDEOS = 3;
const SD20_MAX_AUDIOS = 3;
const SD20_MAX_MIXED = 15;
const SD20_FAST_MAX_IMAGES = 9;
const SD20_FAST_MAX_AUDIOS = 3;
const SD20_FAST_MAX_MIXED = 12;
const SD20_FAST_MIN_AUDIO_SEC = 2;
const SD20_FAST_MAX_AUDIO_SEC = 15;
const SD20_FAST_MAX_AUDIO_TOTAL_SEC = 15;
const SD25_PRIMARY_MAX_IMAGES = 30;
const SD25_PRIMARY_MAX_AUDIOS = 10;
const SD25_PRIMARY_MAX_MIXED = 50;
const SD25_MF_MAX_IMAGES = 30;
const SD25_MF_MAX_VIDEOS = 10;
const SD25_MF_MAX_AUDIOS = 10;
const SD25_MF_MAX_MIXED = 50;
const SD25_TR_MAX_IMAGES = 30;
const SD25_TR_MAX_VIDEOS = 10;
const SD25_TR_MAX_AUDIOS = 10;
const SD25_TR_MAX_MIXED = 30;
const SD25_TR_MAX_VIDEO_TOTAL_SEC = 30;
const SD25_TR_VIDEO_TOLERANCE_SEC = 0.5;
const SD25_TR_MAX_AUDIO_TOTAL_SEC = 30;
const SD25_MAX_IMAGES = 30;
const SD25_MAX_VIDEOS = 10;
const SD25_MAX_AUDIOS = 10;
const SD25_MAX_MIXED = 30;
const SD25_FAST_MAX_IMAGES = 10;
const SD25_FAST_MAX_VIDEOS = 5;
const SD25_FAST_MAX_AUDIOS = 5;
const SD25_FAST_MAX_MIXED = 20;
const SD25_IMAGE_UPLOAD_CONCURRENCY = 4;

const SD25_MAX_IMAGE_BYTES = 20 * 1024 * 1024; // 20 MiB
const SD25_MAX_VIDEO_BYTES = 200 * 1024 * 1024; // 200 MB
const SD25_MAX_AUDIO_BYTES = 15 * 1024 * 1024; // 15 MB

const SD25_MIN_REF_DURATION_SEC = 2;
const SD25_MAX_REF_DURATION_SEC = 30;
const SD25_MAX_VIDEO_TOTAL_SEC = 15;
const SD25_MAX_AUDIO_TOTAL_SEC = 30;
const SD25_MAX_AV_COMBINED_SEC = 30;
const SD25_PROBE_TIMEOUT_MS = 3000;

const SD25_POLL_INTERVAL_MS = 5000;
const SD25_MAX_POLL_ATTEMPTS = 240;
const SD25_MAX_CONSECUTIVE_POLL_ERRORS = 12;
const SD25_MAX_CONSECUTIVE_AUTH_ERRORS = 3;

export interface SD25RouteOption {
    id: "primary" | "mf" | "tr" | "official" | "fallback" | "hy" | "mo" | "per_second";
    label: string;
    badge: string;
    modelId: string;
    description: string;
}

export const SD20_ROUTES: SD25RouteOption[] = [
    {
        id: "primary",
        label: "默认主线路（MF）",
        badge: "推荐",
        modelId: SD20_PRIMARY_MODEL_ID,
        description: "480p/720p/1080p/4K · 4–15秒 · 9图3视频3音频 · 支持6种画面比例",
    },
    {
        id: "hy",
        label: "不卡脸线路（HY）",
        badge: "不卡脸",
        modelId: SD20_HY_MODEL_ID,
        description: "720p · 4–15秒 · 9图3视频3音频 · 原生不卡脸 · 16:9/9:16/1:1",
    },
];

export const SD25_ROUTES: SD25RouteOption[] = [
    {
        id: "primary",
        label: "默认主线路（特惠）",
        badge: "推荐",
        modelId: SD25_PRIMARY_MODEL_ID,
        description: "480p/720p/1080p · 4–30秒 · 30图10音频 · 支持首尾帧 · 速度快不卡脸",
    },
    {
        id: "mf",
        label: "全能线路（MF）",
        badge: "1080p特惠",
        modelId: SD25_MF_MODEL_ID,
        description: "480p/720p/1080p · 4–30秒 · 30图/10视频/10音频（合计≤50）",
    },
    {
        id: "tr",
        label: "长提示词全能（TR）",
        badge: "45K/720p",
        modelId: SD25_TR_MODEL_ID,
        description: "720p · 5–30秒 · 30图/10视频/10音频（合计≤30）· 45K提示词 · ¥4.5/次",
    },
    {
        id: "official",
        label: "官转线路（AZ）",
        badge: "官转",
        modelId: SD25_AZ_MODEL_ID,
        description: "720p · 4–30秒 · 30图10音频 · 支持首尾帧 · 官转稳定",
    },
    {
        id: "fallback",
        label: "兜底线路（全能参考）",
        badge: "兜底",
        modelId: SD25_FALLBACK_MODEL_ID,
        description: "720p · 4–30秒 · 30图/10视频/10音频（合计≤30）· 含视频参考自动切此线路",
    },
];

export type SD25RouteHealthStatus =
    | "idle"
    | "checking"
    | "available"
    | "unauthorized"
    | "auth_error"
    | "error";

export interface SD25RouteProbeResult {
    modelId: string;
    status: SD25RouteHealthStatus;
    latencyMs?: number;
    message: string;
    checkedAt?: number;
}

export const checkRoutesStatus = async (
    baseUrl: string,
    apiKey: string,
    routes: SD25RouteOption[]
): Promise<Record<string, SD25RouteProbeResult>> => {
    const trimmedKey = String(apiKey || "").trim();
    const checkedAt = Date.now();
    const buildAll = (
        status: SD25RouteHealthStatus,
        message: string,
        latencyMs?: number
    ): Record<string, SD25RouteProbeResult> => {
        const result: Record<string, SD25RouteProbeResult> = {};
        for (const route of routes) {
            result[route.modelId] = {
                modelId: route.modelId,
                status,
                latencyMs,
                message,
                checkedAt,
            };
        }
        return result;
    };

    if (!trimmedKey) {
        return buildAll("error", "未填写 API Key");
    }

    const url = constructUrl(String(baseUrl || "").trim() || SD25_DEFAULT_BASE_URL, "/v1/models");
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    const startTime = typeof performance !== "undefined" ? performance.now() : Date.now();

    try {
        const res = await fetch(url, {
            method: "GET",
            headers: {
                Authorization: `Bearer ${trimmedKey}`,
                Accept: "application/json",
            },
            signal: controller.signal,
        });
        const elapsed = (typeof performance !== "undefined" ? performance.now() : Date.now()) - startTime;
        const latencyMs = Math.max(1, Math.round(elapsed));

        if (res.status === 401 || res.status === 403) {
            return buildAll("auth_error", "API Key 无效或未授权", latencyMs);
        }
        if (!res.ok) {
            return buildAll("error", `网关异常 (HTTP ${res.status})`, latencyMs);
        }

        let json: any = null;
        try {
            json = await res.json();
        } catch {
            return buildAll("available", `网关在线 · ${latencyMs}ms`, latencyMs);
        }

        const rawList = Array.isArray(json?.data)
            ? json.data
            : Array.isArray(json?.models)
                ? json.models
                : Array.isArray(json?.data?.models)
                    ? json.data.models
                    : [];

        const extractedIds = rawList
            .map((item: any) =>
                String(
                    typeof item === "string"
                        ? item
                        : item?.id || item?.model || item?.name || ""
                ).trim()
            )
            .filter(Boolean);

        if (extractedIds.length === 0) {
            return buildAll("available", `网关在线 · ${latencyMs}ms`, latencyMs);
        }

        const lowerSet = new Set(extractedIds.map((id: string) => id.toLowerCase()));
        const result: Record<string, SD25RouteProbeResult> = {};
        for (const route of routes) {
            const matched =
                extractedIds.includes(route.modelId) ||
                lowerSet.has(route.modelId.toLowerCase());
            result[route.modelId] = matched
                ? {
                      modelId: route.modelId,
                      status: "available",
                      latencyMs,
                      message: `可用 · ${latencyMs}ms`,
                      checkedAt,
                  }
                : {
                      modelId: route.modelId,
                      status: "unauthorized",
                      latencyMs,
                      message: "当前令牌未开通该线路",
                      checkedAt,
                  };
        }
        return result;
    } catch (err: any) {
        const isAbort = err?.name === "AbortError";
        return buildAll("error", isAbort ? "检测超时（12s）" : "网络连接失败");
    } finally {
        clearTimeout(timer);
    }
};

export const checkSD25RoutesStatus = async (
    baseUrl: string,
    apiKey: string
): Promise<Record<string, SD25RouteProbeResult>> => {
    return await checkRoutesStatus(baseUrl, apiKey, SD25_ROUTES);
};

export const checkSD20RoutesStatus = async (
    baseUrl: string,
    apiKey: string
): Promise<Record<string, SD25RouteProbeResult>> => {
    return await checkRoutesStatus(baseUrl, apiKey, SD20_ROUTES);
};

export interface SD25MediaInput {
    src: string;
    isVideo?: boolean;
    isAudio?: boolean;
    audioFile?: File;
    audioUrlExpiresAt?: number;
}

const generateIdempotencyKey = (): string => {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
        return crypto.randomUUID();
    }
    return `sd25-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
};

const normalizeSD25Prompt = (
    prompt: string,
    label: string = "SD 2.5",
    maxLength: number = SD25_MAX_PROMPT_LENGTH
): string => {
    const normalized = String(prompt || "")
        .replace(/@(image|video|audio)\s+(\d+)/gi, (_match, kind: string, index: string) => {
            return `@${kind.toLowerCase()}${index}`;
        })
        .replace(/@(图片|图|视频|音频)\s+(\d+)/g, (_match, kind: string, index: string) => {
            return `@${kind}${index}`;
        })
        .trim();

    if (!normalized) {
        throw new Error(`${label} 提示词不能为空。`);
    }
    if (normalized.length > maxLength) {
        throw new Error(`${label} 提示词长度不能超过 ${maxLength} 字符。`);
    }
    return normalized;
};

const parseSD25Duration = (
    duration: string,
    defaultSeconds: number = 4,
    label: string = "SD 2.5",
    maxSeconds: number = 30,
    minSeconds: number = 4
): number => {
    const raw = String(duration || "").trim();
    if (!raw) return defaultSeconds;
    const parsed = parseInt(raw, 10);
    if (!Number.isFinite(parsed) || parsed < minSeconds || parsed > maxSeconds) {
        throw new Error(`${label} 输出时长仅支持 ${minSeconds}–${maxSeconds} 秒整数。`);
    }
    return parsed;
};

const normalizeSD20Resolution = (resolution: string): string => {
    const normalized = String(resolution || "").trim().toLowerCase();
    return SD20_RESOLUTION_MAP[normalized] || "480p";
};

const normalizeSD20HyRatio = (aspectRatio: string): string => {
    const value = String(aspectRatio || "").trim();
    return SD20_HY_ALLOWED_RATIOS.has(value) ? value : "16:9";
};

const normalizeSD20FastRatio = (aspectRatio: string): string => {
    const value = String(aspectRatio || "").trim();
    return SD20_FAST_ALLOWED_RATIOS.has(value) ? value : "16:9";
};

const normalizeSD20FastResolution = (resolution: string): string => {
    const normalized = String(resolution || "").trim().toLowerCase();
    return SD20_FAST_ALLOWED_RESOLUTIONS.has(normalized) ? normalized : "720p";
};

const normalizeSD25FastResolution = (resolution: string): string => {
    const normalized = String(resolution || "").trim().toLowerCase();
    return SD25_FAST_ALLOWED_RESOLUTIONS.has(normalized) ? normalized : "480p";
};

const normalizeSD25PrimaryResolution = (resolution: string): string => {
    const normalized = String(resolution || "").trim().toLowerCase();
    return SD25_PRIMARY_ALLOWED_RESOLUTIONS.has(normalized) ? normalized : "720p";
};

const normalizeSD25MfResolution = (resolution: string): string => {
    const normalized = String(resolution || "").trim().toLowerCase();
    return SD25_PRIMARY_ALLOWED_RESOLUTIONS.has(normalized) ? normalized : "480p";
};

const normalizeSD25Ratio = (aspectRatio: string): string => {
    const value = String(aspectRatio || "").trim();
    return SD25_ALLOWED_RATIOS.has(value) ? value : "16:9";
};

const isPrivateOrLocalHostname = (hostname: string): boolean => {
    const host = String(hostname || "").trim().toLowerCase();
    if (!host) return true;
    if (host === "localhost" || host === "127.0.0.1" || host === "0.0.0.0" || host === "::1" || host === "[::1]" || host.endsWith(".local")) {
        return true;
    }
    if (/^10\./.test(host) || /^192\.168\./.test(host) || /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)) {
        return true;
    }
    return false;
};

const isPublicHttps443Url = (src: string): boolean => {
    try {
        const url = new URL(String(src || "").trim());
        if (url.protocol !== "https:") return false;
        if (url.port && url.port !== "443") return false;
        if (isPrivateOrLocalHostname(url.hostname)) return false;
        return true;
    } catch (_error) {
        return false;
    }
};

const inferMediaExtension = (mimeType: string, kind: "video" | "audio"): string => {
    const mime = String(mimeType || "").toLowerCase();
    if (kind === "video") {
        if (mime.includes("webm")) return "webm";
        if (mime.includes("quicktime") || mime.includes("mov")) return "mov";
        return "mp4";
    }
    if (mime.includes("wav")) return "wav";
    return "mp3";
};

const estimateDataUrlBytes = (dataUrl: string): number | null => {
    const commaIdx = dataUrl.indexOf(",");
    if (commaIdx < 0) return null;
    const header = dataUrl.slice(0, commaIdx).toLowerCase();
    const body = dataUrl.slice(commaIdx + 1).trim();
    if (!body) return 0;
    if (header.includes(";base64")) {
        const padding = body.endsWith("==") ? 2 : body.endsWith("=") ? 1 : 0;
        return Math.floor((body.length * 3) / 4) - padding;
    }
    try {
        return new TextEncoder().encode(decodeURIComponent(body)).length;
    } catch (_error) {
        return body.length;
    }
};

const checkLocalImageSize = async (src: string): Promise<void> => {
    if (src.startsWith("data:")) {
        const bytes = estimateDataUrlBytes(src);
        if (bytes !== null && bytes > SD25_MAX_IMAGE_BYTES) {
            throw new Error("SD 2.5 单张参考图片不能超过 20 MiB。");
        }
        return;
    }
    if (src.startsWith("blob:")) {
        const res = await fetch(src);
        if (!res.ok) {
            throw new Error(`无法读取本地图片资源 (${res.status})。`);
        }
        const blob = await res.blob();
        if (blob.size > SD25_MAX_IMAGE_BYTES) {
            throw new Error("SD 2.5 单张参考图片不能超过 20 MiB。");
        }
    }
};

const fetchLocalSourceAsFile = async (
    src: string,
    kind: "video" | "audio",
    index: number,
    maxBytes?: number,
    maxLabel?: string
): Promise<File> => {
    const response = await fetch(src);
    if (!response.ok) {
        throw new Error(`无法读取本地${kind === "video" ? "视频" : "音频"}资源 (${response.status})。`);
    }
    const blob = await response.blob();
    if (maxBytes && maxLabel && blob.size > maxBytes) {
        throw new Error(`单个参考${kind === "video" ? "视频" : "音频"}不能超过 ${maxLabel}。`);
    }
    const fallbackMime = kind === "video" ? "video/mp4" : "audio/mpeg";
    const mimeType = blob.type || fallbackMime;
    const ext = inferMediaExtension(mimeType, kind);
    return new File([blob], `sd25-${kind}-${Date.now()}-${index}.${ext}`, { type: mimeType });
};

const probeMediaDurationSeconds = async (
    sourceUrl: string,
    kind: "video" | "audio"
): Promise<number | null> => {
    if (typeof document === "undefined" || !sourceUrl) return null;

    return await new Promise<number | null>((resolve) => {
        const element = document.createElement(kind);
        let settled = false;

        const finish = (value: number | null) => {
            if (settled) return;
            settled = true;
            window.clearTimeout(timerId);
            element.onloadedmetadata = null;
            element.onerror = null;
            try {
                element.removeAttribute("src");
                element.load();
            } catch (_err) {
                // Ignore cleanup error
            }
            resolve(value);
        };

        const timerId = window.setTimeout(() => finish(null), SD25_PROBE_TIMEOUT_MS);
        element.preload = "metadata";
        element.onloadedmetadata = () => {
            const dur = element.duration;
            finish(Number.isFinite(dur) && dur > 0 ? dur : null);
        };
        element.onerror = () => finish(null);
        element.src = sourceUrl;
    });
};

const probeItemDuration = async (
    item: SD25MediaInput,
    kind: "video" | "audio"
): Promise<number | null> => {
    if (kind === "audio" && item.audioFile instanceof File && typeof URL !== "undefined" && typeof URL.createObjectURL === "function") {
        const objectUrl = URL.createObjectURL(item.audioFile);
        try {
            return await probeMediaDurationSeconds(objectUrl, "audio");
        } finally {
            URL.revokeObjectURL(objectUrl);
        }
    }
    if (!item.src) return null;
    return await probeMediaDurationSeconds(item.src, kind);
};

const runWithConcurrency = async <T, R>(
    items: T[],
    concurrency: number,
    worker: (item: T, index: number) => Promise<R>
): Promise<R[]> => {
    const results: R[] = new Array(items.length);
    let cursor = 0;

    const runWorker = async () => {
        while (cursor < items.length) {
            const current = cursor++;
            results[current] = await worker(items[current], current);
        }
    };

    const workerCount = Math.min(Math.max(1, concurrency), items.length);
    await Promise.all(Array.from({ length: workerCount }, () => runWorker()));
    return results;
};

const classifyMediaKind = (input: SD25MediaInput): "image" | "video" | "audio" => {
    if (input.isAudio) return "audio";
    if (input.isVideo) return "video";
    const src = String(input.src || "").toLowerCase();
    if (src.startsWith("data:audio/") || /\.(mp3|wav|flac|m4a|aac|ogg)(?:[?#]|$)/i.test(src)) {
        return "audio";
    }
    if (src.startsWith("data:video/") || /\.(mp4|webm|mov|mkv|avi)(?:[?#]|$)/i.test(src)) {
        return "video";
    }
    return "image";
};

const splitRawMediaInputs = (
    inputs: SD25MediaInput[]
): { rawImages: string[]; rawVideos: SD25MediaInput[]; rawAudios: SD25MediaInput[] } => {
    const rawImages: string[] = [];
    const rawVideos: SD25MediaInput[] = [];
    const rawAudios: SD25MediaInput[] = [];

    for (const input of inputs || []) {
        const src = String(input?.src || "").trim();
        if (!src && !(input?.audioFile instanceof File)) continue;

        const kind = classifyMediaKind(input);
        if (kind === "image") {
            rawImages.push(src);
        } else if (kind === "video") {
            rawVideos.push({ ...input, src });
        } else {
            rawAudios.push({ ...input, src });
        }
    }

    return { rawImages, rawVideos, rawAudios };
};

const validateInputCounts = (
    rawImages: string[],
    rawVideos: SD25MediaInput[],
    rawAudios: SD25MediaInput[],
    limits: { images: number; videos: number; audios: number; mixed: number },
    label: string
) => {
    if (rawImages.length > limits.images) {
        throw new Error(`${label} 最多支持 ${limits.images} 张参考图片（当前 ${rawImages.length} 张）。`);
    }
    if (rawVideos.length > limits.videos) {
        throw new Error(`${label} 最多支持 ${limits.videos} 段参考视频（当前 ${rawVideos.length} 段）。`);
    }
    if (rawAudios.length > limits.audios) {
        throw new Error(`${label} 最多支持 ${limits.audios} 段参考音频（当前 ${rawAudios.length} 段）。`);
    }
    const totalCount = rawImages.length + rawVideos.length + rawAudios.length;
    if (totalCount > limits.mixed) {
        throw new Error(`${label} 图片、视频、音频参考总数不能超过 ${limits.mixed} 个（当前 ${totalCount} 个）。`);
    }
};

const resolvePublicReferenceUrls = async (
    rawImages: string[],
    rawVideos: SD25MediaInput[],
    rawAudios: SD25MediaInput[],
    label: string,
    enforceFileSizeLimits: boolean
): Promise<{ images: string[]; videos: string[]; audios: string[] }> => {
    const images = rawImages.length > 0
        ? await runWithConcurrency(rawImages, SD25_IMAGE_UPLOAD_CONCURRENCY, async (src) => {
            if (isPublicHttps443Url(src)) return src;
            if (enforceFileSizeLimits) {
                await checkLocalImageSize(src);
            }
            const uploadedUrl = await uploadImageSourceToImgbb(src);
            if (!isPublicHttps443Url(uploadedUrl)) {
                throw new Error(`${label} 参考图片必须为公网 HTTPS（443 端口）直链。`);
            }
            return uploadedUrl;
        })
        : [];

    const videos = await Promise.all(
        rawVideos.map(async (item, index) => {
            if (isPublicHttps443Url(item.src)) return item.src;
            if (item.src.startsWith("blob:") || item.src.startsWith("data:video/")) {
                const file = await fetchLocalSourceAsFile(
                    item.src,
                    "video",
                    index + 1,
                    enforceFileSizeLimits ? SD25_MAX_VIDEO_BYTES : undefined,
                    enforceFileSizeLimits ? "200 MB" : undefined
                );
                const uploaded = await uploadAudioToTmpFiles(file);
                if (!isPublicHttps443Url(uploaded.url)) {
                    throw new Error(`${label} 参考视频必须为公网 HTTPS（443 端口）直链。`);
                }
                return uploaded.url;
            }
            throw new Error(`${label} 参考视频必须为公网 HTTPS（443 端口）直链。`);
        })
    );

    const audios = await Promise.all(
        rawAudios.map(async (item, index) => {
            const hasLocalAudio = item.audioFile instanceof Blob;
            if (isPublicHttps443Url(item.src) && (!hasLocalAudio || isTemporaryAudioUrlUsable(item.src, item.audioUrlExpiresAt))) {
                return item.src;
            }
            if (hasLocalAudio && item.audioFile) {
                if (enforceFileSizeLimits && item.audioFile.size > SD25_MAX_AUDIO_BYTES) {
                    throw new Error(`${label} 单个参考音频不能超过 15 MB。`);
                }
                const uploaded = await uploadAudioToTmpFiles(item.audioFile);
                if (!isPublicHttps443Url(uploaded.url)) {
                    throw new Error(`${label} 参考音频必须为公网 HTTPS（443 端口）直链。`);
                }
                return uploaded.url;
            }
            if (item.src.startsWith("blob:") || item.src.startsWith("data:audio/")) {
                const file = await fetchLocalSourceAsFile(
                    item.src,
                    "audio",
                    index + 1,
                    enforceFileSizeLimits ? SD25_MAX_AUDIO_BYTES : undefined,
                    enforceFileSizeLimits ? "15 MB" : undefined
                );
                const uploaded = await uploadAudioToTmpFiles(file);
                if (!isPublicHttps443Url(uploaded.url)) {
                    throw new Error(`${label} 参考音频必须为公网 HTTPS（443 端口）直链。`);
                }
                return uploaded.url;
            }
            throw new Error(`${label} 参考音频必须为公网 HTTPS（443 端口）直链。`);
        })
    );

    return { images, videos, audios };
};

const prepareSD25Inputs = async (
    inputs: SD25MediaInput[],
    durationSeconds: number
): Promise<{ images: string[]; videos: string[]; audios: string[] }> => {
    const { rawImages, rawVideos, rawAudios } = splitRawMediaInputs(inputs);

    validateInputCounts(
        rawImages,
        rawVideos,
        rawAudios,
        { images: SD25_MAX_IMAGES, videos: SD25_MAX_VIDEOS, audios: SD25_MAX_AUDIOS, mixed: SD25_MAX_MIXED },
        "SD 2.5"
    );
    if (rawAudios.length > 0 && rawImages.length === 0) {
        throw new Error("SD 2.5 音频参考必须同时搭配至少 1 张参考图片。");
    }
    if ((rawImages.length > 9 || rawVideos.length > 0 || rawAudios.length > 0) && durationSeconds < 5) {
        throw new Error("SD 2.5 超过 9 张图片或包含视频/音频参考时，输出时长至少为 5 秒。");
    }

    // Best-effort browser duration check for videos & audios.
    const [videoDurations, audioDurations] = await Promise.all([
        Promise.all(rawVideos.map((item) => probeItemDuration(item, "video"))),
        Promise.all(rawAudios.map((item) => probeItemDuration(item, "audio"))),
    ]);

    let totalVideoSeconds = 0;
    for (let i = 0; i < videoDurations.length; i++) {
        const d = videoDurations[i];
        if (d === null) continue;
        if (d < SD25_MIN_REF_DURATION_SEC || d > SD25_MAX_REF_DURATION_SEC) {
            throw new Error(`SD 2.5 第 ${i + 1} 段参考视频时长为 ${d.toFixed(1)} 秒，每段需在 ${SD25_MIN_REF_DURATION_SEC}–${SD25_MAX_REF_DURATION_SEC} 秒之间。`);
        }
        totalVideoSeconds += d;
    }

    let totalAudioSeconds = 0;
    for (let i = 0; i < audioDurations.length; i++) {
        const d = audioDurations[i];
        if (d === null) continue;
        if (d < SD25_MIN_REF_DURATION_SEC || d > SD25_MAX_REF_DURATION_SEC) {
            throw new Error(`SD 2.5 第 ${i + 1} 段参考音频时长为 ${d.toFixed(1)} 秒，每段需在 ${SD25_MIN_REF_DURATION_SEC}–${SD25_MAX_REF_DURATION_SEC} 秒之间。`);
        }
        totalAudioSeconds += d;
    }

    if (totalVideoSeconds > SD25_MAX_VIDEO_TOTAL_SEC) {
        throw new Error(`SD 2.5 参考视频合计实测时长为 ${totalVideoSeconds.toFixed(1)} 秒，不能超过 ${SD25_MAX_VIDEO_TOTAL_SEC} 秒。`);
    }
    if (totalAudioSeconds > SD25_MAX_AUDIO_TOTAL_SEC) {
        throw new Error(`SD 2.5 参考音频合计实测时长为 ${totalAudioSeconds.toFixed(1)} 秒，不能超过 ${SD25_MAX_AUDIO_TOTAL_SEC} 秒。`);
    }
    if (totalVideoSeconds + totalAudioSeconds > SD25_MAX_AV_COMBINED_SEC) {
        throw new Error(`SD 2.5 参考音视频合计实测时长为 ${(totalVideoSeconds + totalAudioSeconds).toFixed(1)} 秒，不能超过 ${SD25_MAX_AV_COMBINED_SEC} 秒。`);
    }

    return await resolvePublicReferenceUrls(rawImages, rawVideos, rawAudios, "SD 2.5", true);
};

const prepareSD25MfInputs = async (
    inputs: SD25MediaInput[]
): Promise<{ images: string[]; videos: string[]; audios: string[] }> => {
    const { rawImages, rawVideos, rawAudios } = splitRawMediaInputs(inputs);

    validateInputCounts(
        rawImages,
        rawVideos,
        rawAudios,
        { images: SD25_MF_MAX_IMAGES, videos: SD25_MF_MAX_VIDEOS, audios: SD25_MF_MAX_AUDIOS, mixed: SD25_MF_MAX_MIXED },
        "SD 2.5 (MF)"
    );

    return await resolvePublicReferenceUrls(rawImages, rawVideos, rawAudios, "SD 2.5 (MF)", false);
};

const prepareSD25TrInputs = async (
    inputs: SD25MediaInput[]
): Promise<{ images: string[]; videos: string[]; audios: string[] }> => {
    const { rawImages, rawVideos, rawAudios } = splitRawMediaInputs(inputs);

    validateInputCounts(
        rawImages,
        rawVideos,
        rawAudios,
        { images: SD25_TR_MAX_IMAGES, videos: SD25_TR_MAX_VIDEOS, audios: SD25_TR_MAX_AUDIOS, mixed: SD25_TR_MAX_MIXED },
        "SD 2.5 (TR)"
    );

    if (rawVideos.length > 0 || rawAudios.length > 0) {
        const [videoDurations, audioDurations] = await Promise.all([
            Promise.all(rawVideos.map((item) => probeItemDuration(item, "video"))),
            Promise.all(rawAudios.map((item) => probeItemDuration(item, "audio"))),
        ]);

        const maxAllowedVideoSec = SD25_TR_MAX_VIDEO_TOTAL_SEC + SD25_TR_VIDEO_TOLERANCE_SEC;
        let totalVideoSeconds = 0;
        for (let i = 0; i < videoDurations.length; i++) {
            const d = videoDurations[i];
            if (d === null) continue;
            if (d < SD25_MIN_REF_DURATION_SEC || d > maxAllowedVideoSec) {
                throw new Error(`SD 2.5 (TR) 第 ${i + 1} 段参考视频时长为 ${d.toFixed(1)} 秒，每段需在 ${SD25_MIN_REF_DURATION_SEC}–${SD25_TR_MAX_VIDEO_TOTAL_SEC} 秒之间。`);
            }
            totalVideoSeconds += d;
        }
        if (totalVideoSeconds > maxAllowedVideoSec) {
            throw new Error(`SD 2.5 (TR) 参考视频合计实测时长为 ${totalVideoSeconds.toFixed(1)} 秒，不能超过 ${SD25_TR_MAX_VIDEO_TOTAL_SEC} 秒。`);
        }

        let totalAudioSeconds = 0;
        for (let i = 0; i < audioDurations.length; i++) {
            const d = audioDurations[i];
            if (d === null) continue;
            if (d < SD25_MIN_REF_DURATION_SEC || d > SD25_TR_MAX_AUDIO_TOTAL_SEC) {
                throw new Error(`SD 2.5 (TR) 第 ${i + 1} 段参考音频时长为 ${d.toFixed(1)} 秒，每段需在 ${SD25_MIN_REF_DURATION_SEC}–${SD25_TR_MAX_AUDIO_TOTAL_SEC} 秒之间。`);
            }
            totalAudioSeconds += d;
        }
        if (totalAudioSeconds > SD25_TR_MAX_AUDIO_TOTAL_SEC) {
            throw new Error(`SD 2.5 (TR) 参考音频合计实测时长为 ${totalAudioSeconds.toFixed(1)} 秒，不能超过 ${SD25_TR_MAX_AUDIO_TOTAL_SEC} 秒。`);
        }
    }

    return await resolvePublicReferenceUrls(rawImages, rawVideos, rawAudios, "SD 2.5 (TR)", false);
};

const prepareSD25FastInputs = async (
    inputs: SD25MediaInput[]
): Promise<{ images: string[]; videos: string[]; audios: string[] }> => {
    const { rawImages, rawVideos, rawAudios } = splitRawMediaInputs(inputs);

    validateInputCounts(
        rawImages,
        rawVideos,
        rawAudios,
        { images: SD25_FAST_MAX_IMAGES, videos: SD25_FAST_MAX_VIDEOS, audios: SD25_FAST_MAX_AUDIOS, mixed: SD25_FAST_MAX_MIXED },
        "SD 2.5 Fast"
    );

    return await resolvePublicReferenceUrls(rawImages, rawVideos, rawAudios, "SD 2.5 Fast", false);
};

const prepareSD20Inputs = async (
    inputs: SD25MediaInput[]
): Promise<{ images: string[]; videos: string[]; audios: string[] }> => {
    const { rawImages, rawVideos, rawAudios } = splitRawMediaInputs(inputs);

    validateInputCounts(
        rawImages,
        rawVideos,
        rawAudios,
        { images: SD20_MAX_IMAGES, videos: SD20_MAX_VIDEOS, audios: SD20_MAX_AUDIOS, mixed: SD20_MAX_MIXED },
        "SD 2.0"
    );

    return await resolvePublicReferenceUrls(rawImages, rawVideos, rawAudios, "SD 2.0", false);
};

const prepareSD20FastInputs = async (
    inputs: SD25MediaInput[]
): Promise<{ images: string[]; audios: string[] }> => {
    const { rawImages, rawVideos, rawAudios } = splitRawMediaInputs(inputs);

    if (rawVideos.length > 0) {
        throw new Error("SD 2.0 Fast 不支持参考视频（仅支持最多 9 张图片和 3 段音频）。");
    }

    validateInputCounts(
        rawImages,
        rawVideos,
        rawAudios,
        { images: SD20_FAST_MAX_IMAGES, videos: 0, audios: SD20_FAST_MAX_AUDIOS, mixed: SD20_FAST_MAX_MIXED },
        "SD 2.0 Fast"
    );

    if (rawAudios.length > 0) {
        const audioDurations = await Promise.all(rawAudios.map((item) => probeItemDuration(item, "audio")));
        let totalAudioSeconds = 0;
        for (let i = 0; i < audioDurations.length; i++) {
            const d = audioDurations[i];
            if (d === null) continue;
            if (d < SD20_FAST_MIN_AUDIO_SEC || d > SD20_FAST_MAX_AUDIO_SEC) {
                throw new Error(`SD 2.0 Fast 第 ${i + 1} 段参考音频时长为 ${d.toFixed(1)} 秒，每段需在 ${SD20_FAST_MIN_AUDIO_SEC}–${SD20_FAST_MAX_AUDIO_SEC} 秒之间。`);
            }
            totalAudioSeconds += d;
        }
        if (totalAudioSeconds > SD20_FAST_MAX_AUDIO_TOTAL_SEC) {
            throw new Error(`SD 2.0 Fast 参考音频合计实测时长为 ${totalAudioSeconds.toFixed(1)} 秒，不能超过 ${SD20_FAST_MAX_AUDIO_TOTAL_SEC} 秒。`);
        }
    }

    const { images, audios } = await resolvePublicReferenceUrls(rawImages, [], rawAudios, "SD 2.0 Fast", false);
    return { images, audios };
};

const prepareSD25PrimaryInputs = async (
    inputs: SD25MediaInput[],
    label: string = "SD 2.5",
    enforceMinAudioSec: boolean = true
): Promise<{ images: string[]; audios: string[] }> => {
    const { rawImages, rawVideos, rawAudios } = splitRawMediaInputs(inputs);

    if (rawVideos.length > 0) {
        throw new Error(`${label} 当前线路不支持参考视频（将自动切换至兜底线路）。`);
    }

    validateInputCounts(
        rawImages,
        rawVideos,
        rawAudios,
        { images: SD25_PRIMARY_MAX_IMAGES, videos: 0, audios: SD25_PRIMARY_MAX_AUDIOS, mixed: SD25_PRIMARY_MAX_MIXED },
        label
    );

    if (rawAudios.length > 0) {
        const audioDurations = await Promise.all(rawAudios.map((item) => probeItemDuration(item, "audio")));
        let totalAudioSeconds = 0;
        for (let i = 0; i < audioDurations.length; i++) {
            const d = audioDurations[i];
            if (d === null) continue;
            if (enforceMinAudioSec && (d < SD25_MIN_REF_DURATION_SEC || d > SD25_MAX_REF_DURATION_SEC)) {
                throw new Error(`${label} 第 ${i + 1} 段参考音频时长为 ${d.toFixed(1)} 秒，每段需在 ${SD25_MIN_REF_DURATION_SEC}–${SD25_MAX_REF_DURATION_SEC} 秒之间。`);
            }
            totalAudioSeconds += d;
        }
        if (totalAudioSeconds > SD25_MAX_AUDIO_TOTAL_SEC) {
            throw new Error(`${label} 参考音频合计实测时长为 ${totalAudioSeconds.toFixed(1)} 秒，不能超过 ${SD25_MAX_AUDIO_TOTAL_SEC} 秒。`);
        }
    }

    const { images, audios } = await resolvePublicReferenceUrls(rawImages, [], rawAudios, label, false);
    return { images, audios };
};

const extractSD25TaskId = (payload: any): string => {
    const candidates = [
        payload?.id,
        payload?.task_id,
        payload?.data?.id,
        payload?.data?.task_id,
    ];
    for (const candidate of candidates) {
        if (candidate !== undefined && candidate !== null && String(candidate).trim()) {
            return String(candidate).trim();
        }
    }
    return "";
};

const extractSD25Status = (payload: any): string => {
    const candidates = [
        payload?.status,
        payload?.state,
        payload?.task_status,
        payload?.data?.status,
        payload?.data?.state,
        payload?.data?.task_status,
    ];
    for (const candidate of candidates) {
        if (candidate !== undefined && candidate !== null && String(candidate).trim()) {
            return String(candidate).trim().toLowerCase();
        }
    }
    return "";
};

const extractSD25DeliveryStatus = (payload: any): string => {
    const candidates = [
        payload?.delivery_status,
        payload?.delivery?.status,
        payload?.data?.delivery_status,
        payload?.data?.delivery?.status,
    ];
    for (const candidate of candidates) {
        if (candidate !== undefined && candidate !== null && String(candidate).trim()) {
            return String(candidate).trim().toLowerCase();
        }
    }
    return "";
};

const extractSD25Error = (payload: any): string => {
    const codeCandidates = [
        payload?.error?.code,
        payload?.code,
        payload?.data?.error?.code,
        payload?.data?.code,
    ];
    const msgCandidates = [
        payload?.error?.message,
        typeof payload?.error === "string" ? payload.error : "",
        payload?.fail_reason,
        payload?.delivery_error,
        payload?.message,
        payload?.msg,
        payload?.data?.error?.message,
        typeof payload?.data?.error === "string" ? payload.data.error : "",
        payload?.data?.fail_reason,
        payload?.data?.delivery_error,
        payload?.data?.message,
        payload?.data?.msg,
    ];

    let code = "";
    for (const candidate of codeCandidates) {
        if (candidate !== undefined && candidate !== null && String(candidate).trim()) {
            const normalized = String(candidate).trim();
            if (normalized !== "0" && normalized.toLowerCase() !== "ok" && normalized.toLowerCase() !== "success") {
                code = normalized;
                break;
            }
        }
    }

    let message = "";
    for (const candidate of msgCandidates) {
        if (typeof candidate === "string" && candidate.trim()) {
            message = candidate.trim();
            break;
        }
    }

    if (code && message) return `[${code}] ${message}`;
    if (message) return message;
    if (code) return code;
    return "Unknown error";
};

const isAuthenticatedContentEndpoint = (url: string): boolean => {
    return /\/videos\/[^/]+\/content(?:[?#]|$)/i.test(url);
};

const extractSD25PlayableUrl = (payload: any, baseUrl: string): string => {
    const containers = [
        payload,
        payload?.data,
        payload?.output,
        payload?.result,
        payload?.delivery,
        payload?.data?.output,
        payload?.data?.result,
        payload?.data?.delivery,
    ];
    const fields = [
        "video_url",
        "download_url",
        "output_url",
        "file_url",
        "short_url",
        "play_url",
        "media_url",
        "url",
    ];

    for (const container of containers) {
        if (!container || typeof container !== "object") continue;
        for (const field of fields) {
            const raw = container[field];
            if (typeof raw !== "string") continue;
            const trimmed = raw.trim();
            if (!trimmed) continue;

            let resolved = "";
            if (/^https?:\/\//i.test(trimmed)) {
                resolved = trimmed;
            } else if (trimmed.startsWith("/")) {
                resolved = constructUrl(baseUrl, trimmed);
            }

            if (resolved && !isAuthenticatedContentEndpoint(resolved)) {
                return resolved;
            }
        }
    }

    return "";
};

const buildTaskEndpointUrl = (baseUrl: string, template: string, taskId: string): string => {
    const encodedId = encodeURIComponent(String(taskId));
    if (template.includes("{task_id}") || template.includes("{id}")) {
        const resolved = template
            .replace(/\{task_id\}/g, encodedId)
            .replace(/\{id\}/g, encodedId);
        return constructUrl(baseUrl, resolved);
    }

    const base = constructUrl(baseUrl, template).replace(/\/$/, "");
    return `${base}/${encodedId}`;
};

const SD25_MAX_POLL_DURATION_MS = SD25_POLL_INTERVAL_MS * SD25_MAX_POLL_ATTEMPTS;

export const pollSD25Task = async (
    config: ModelConfig,
    task: PendingGenerationTask,
    options?: PollTaskOptions
): Promise<string> => {
    const label = task.label || "SD 2.5";
    const baseUrl = String(task.baseUrl || config.baseUrl || SD25_DEFAULT_BASE_URL).trim() || SD25_DEFAULT_BASE_URL;
    const queryUrl = task.queryUrl || buildTaskEndpointUrl(baseUrl, config.queryEndpoint || SD25_DEFAULT_QUERY_ENDPOINT, task.taskId);
    const fallbackDownloadUrl = task.downloadUrl || buildTaskEndpointUrl(
        baseUrl,
        task.downloadEndpoint || config.downloadEndpoint || SD25_DEFAULT_DOWNLOAD_ENDPOINT,
        task.taskId
    );
    const signal = options?.signal;
    const maxDurationMs = task.maxDurationMs || SD25_MAX_POLL_DURATION_MS;
    const pollStartedAt = task.createdAt || Date.now();

    let consecutiveErrors = 0;
    let consecutiveAuthErrors = 0;
    let firstPoll = true;

    while (firstPoll || Date.now() - pollStartedAt < maxDurationMs) {
        throwIfAborted(signal);
        const waitMs = firstPoll && options?.immediateFirstPoll ? 400 : SD25_POLL_INTERVAL_MS;
        firstPoll = false;
        await sleepWithAbort(waitMs, signal);

        let check: any;
        try {
            check = await fetchThirdParty(queryUrl, "GET", null, config, {
                timeout: 15000,
                extraHeaders: {
                    Accept: "application/json",
                },
            });
            consecutiveErrors = 0;
            consecutiveAuthErrors = 0;
        } catch (error: any) {
            if (isAbortError(error)) throw error;
            const statusCode = error?.status;
            if (statusCode === 429) {
                await sleepWithAbort(SD25_POLL_INTERVAL_MS, signal);
                continue;
            }
            if (statusCode === 401 || statusCode === 403) {
                consecutiveAuthErrors++;
                if (consecutiveAuthErrors >= SD25_MAX_CONSECUTIVE_AUTH_ERRORS) {
                    throw error;
                }
                continue;
            }
            if (error?.isNonRetryable && statusCode !== 404) {
                throw error;
            }
            consecutiveErrors++;
            if (consecutiveErrors >= SD25_MAX_CONSECUTIVE_POLL_ERRORS) {
                throw error;
            }
            continue;
        }

        throwIfAborted(signal);
        const status = extractSD25Status(check);
        const deliveryStatus = extractSD25DeliveryStatus(check);

        if (
            ["failed", "failure", "error", "cancelled", "canceled", "expired"].includes(status) ||
            ["failed", "error", "expired"].includes(deliveryStatus)
        ) {
            const terminalError = new Error(`${label} failed: ${extractSD25Error(check)}`);
            (terminalError as any).isTerminalFailure = true;
            throw terminalError;
        }

        if (deliveryStatus) {
            if (deliveryStatus === "ready") {
                return extractSD25PlayableUrl(check, baseUrl) || fallbackDownloadUrl;
            }
            continue;
        }

        if (["completed", "succeeded", "success", "finished", "ok"].includes(status)) {
            return extractSD25PlayableUrl(check, baseUrl) || fallbackDownloadUrl;
        }
    }

    throw new Error(`${label} generation timed out`);
};

const submitAndPollSD25Task = async (
    config: ModelConfig,
    payload: Record<string, any>,
    label: string,
    modelName: string = "SD 2.5",
    onTaskCreated?: OnTaskCreatedCallback,
    signal?: AbortSignal
): Promise<string> => {
    const baseUrl = String(config.baseUrl || SD25_DEFAULT_BASE_URL).trim() || SD25_DEFAULT_BASE_URL;
    const createEndpoint = String(config.endpoint || SD25_DEFAULT_CREATE_ENDPOINT).trim() || SD25_DEFAULT_CREATE_ENDPOINT;
    const createUrl = constructUrl(baseUrl, createEndpoint);

    const idempotencyKey = generateIdempotencyKey();
    const createResponse = await fetchThirdParty(createUrl, "POST", payload, config, {
        timeout: 180000,
        retries: 0, // Paid video create requests must not auto-retry.
        extraHeaders: {
            "Idempotency-Key": idempotencyKey,
            Accept: "application/json",
        },
    });

    const createDeliveryStatus = extractSD25DeliveryStatus(createResponse);
    if (createDeliveryStatus === "ready") {
        const readyUrl = extractSD25PlayableUrl(createResponse, baseUrl);
        if (readyUrl) return readyUrl;
    }

    const taskId = extractSD25TaskId(createResponse);
    if (!taskId) {
        const status = extractSD25Status(createResponse);
        if (["failed", "failure", "error", "cancelled", "canceled", "expired"].includes(status)) {
            const terminalError = new Error(`${label} failed: ${extractSD25Error(createResponse)}`);
            (terminalError as any).isTerminalFailure = true;
            throw terminalError;
        }
        throw new Error(`${label} did not return task_id: ${JSON.stringify(createResponse)}`);
    }

    const pollPath = String(createResponse?.poll_path || createResponse?.data?.poll_path || "").trim();
    const queryUrl = pollPath
        ? constructUrl(baseUrl, pollPath)
        : buildTaskEndpointUrl(baseUrl, config.queryEndpoint || SD25_DEFAULT_QUERY_ENDPOINT, taskId);
    const fallbackDownloadUrl = buildTaskEndpointUrl(
        baseUrl,
        config.downloadEndpoint || SD25_DEFAULT_DOWNLOAD_ENDPOINT,
        taskId
    );

    const pendingTask: PendingGenerationTask = {
        taskId,
        provider: "sd25",
        kind: "VIDEO",
        modelName,
        modelId: String(payload.model || config.modelId || "").trim() || undefined,
        label,
        baseUrl,
        queryUrl,
        downloadUrl: fallbackDownloadUrl,
        downloadEndpoint: config.downloadEndpoint || SD25_DEFAULT_DOWNLOAD_ENDPOINT,
        createdAt: Date.now(),
        maxDurationMs: SD25_MAX_POLL_DURATION_MS,
    };
    onTaskCreated?.(pendingTask);

    return await pollSD25Task(config, pendingTask, { signal });
};

export const generateSD25FallbackVideo = async (
    config: ModelConfig,
    prompt: string,
    aspectRatio: string,
    _resolution: string,
    duration: string,
    inputMedia: SD25MediaInput[],
    options?: { onTaskCreated?: OnTaskCreatedCallback; signal?: AbortSignal; modelName?: string }
): Promise<string> => {
    const normalizedPrompt = normalizeSD25Prompt(prompt, "SD 2.5 兜底");
    const durationSeconds = parseSD25Duration(duration, 4, "SD 2.5 兜底");
    const normalizedRatio = normalizeSD25Ratio(aspectRatio);

    const { images, videos, audios } = await prepareSD25Inputs(inputMedia || [], durationSeconds);

    const payload: Record<string, any> = {
        model: String(config.modelId || SD25_FALLBACK_DEFAULT_MODEL_ID).trim() || SD25_FALLBACK_DEFAULT_MODEL_ID,
        prompt: normalizedPrompt,
        duration: durationSeconds,
        resolution: "720p",
        aspect_ratio: normalizedRatio,
    };

    if (images.length > 0) payload.images = images;
    if (videos.length > 0) payload.videos = videos;
    if (audios.length > 0) payload.audios = audios;

    return await submitAndPollSD25Task(
        config,
        payload,
        "SD 2.5 兜底",
        options?.modelName || "SD 2.5",
        options?.onTaskCreated,
        options?.signal
    );
};

const resolveSD25FallbackConfig = (primaryConfig: ModelConfig): ModelConfig => {
    return {
        ...primaryConfig,
        baseUrl: primaryConfig.baseUrl || SD25_DEFAULT_BASE_URL,
        modelId: SD25_FALLBACK_DEFAULT_MODEL_ID,
        endpoint: SD25_DEFAULT_CREATE_ENDPOINT,
        queryEndpoint: SD25_DEFAULT_QUERY_ENDPOINT,
        downloadEndpoint: SD25_DEFAULT_DOWNLOAD_ENDPOINT,
    };
};

const shouldFallbackFromPrimarySD25 = (error: any): boolean => {
    if (error?.isTerminalFailure === true) return true;
    const status = Number(error?.status);
    return status === 400 || status === 403 || status === 429;
};

export const generateSD25Video = async (
    config: ModelConfig,
    prompt: string,
    aspectRatio: string,
    resolution: string,
    duration: string,
    inputMedia: SD25MediaInput[],
    isStartEndMode: boolean = false,
    options?: { onTaskCreated?: OnTaskCreatedCallback; signal?: AbortSignal; modelName?: string }
): Promise<string> => {
    const rawSplit = splitRawMediaInputs(inputMedia || []);
    const parsedDuration = parseInt(String(duration || "").trim(), 10);
    const hasHeavyOrMediaRefs = rawSplit.rawImages.length > 9 || rawSplit.rawVideos.length > 0 || rawSplit.rawAudios.length > 0;
    const fallbackDuration =
        Number.isFinite(parsedDuration) && parsedDuration >= (hasHeavyOrMediaRefs ? 5 : 4)
            ? `${parsedDuration}s`
            : hasHeavyOrMediaRefs
                ? "5s"
                : "4s";
    const resolvedModelName = options?.modelName || "SD 2.5";

    const selectedModelId = String(config.modelId || SD25_PRIMARY_DEFAULT_MODEL_ID).trim() || SD25_PRIMARY_DEFAULT_MODEL_ID;
    if (selectedModelId === SD25_FALLBACK_DEFAULT_MODEL_ID) {
        return await generateSD25FallbackVideo(config, prompt, aspectRatio, "720p", fallbackDuration, inputMedia || [], options);
    }

    const allowAutoFallback = config.fallbackEnabled !== false;

    if (selectedModelId === SD25_MF_MODEL_ID) {
        const routeLabel = "SD 2.5 (MF)";
        const normalizedPrompt = normalizeSD25Prompt(prompt, routeLabel, SD25_MF_MAX_PROMPT_LENGTH);
        const durationSeconds = parseSD25Duration(duration, 4, routeLabel, 30);
        const normalizedRatio = normalizeSD25Ratio(aspectRatio);
        const normalizedResolution = normalizeSD25MfResolution(resolution);

        const { images, videos, audios } = await prepareSD25MfInputs(inputMedia || []);

        const payload: Record<string, any> = {
            model: selectedModelId,
            prompt: normalizedPrompt,
            duration: durationSeconds,
            aspect_ratio: normalizedRatio,
            resolution: normalizedResolution,
        };

        if (images.length > 0) payload.images = images;
        if (videos.length > 0) payload.videos = videos;
        if (audios.length > 0) payload.audios = audios;

        try {
            return await submitAndPollSD25Task(config, payload, routeLabel, resolvedModelName, options?.onTaskCreated, options?.signal);
        } catch (primaryError: any) {
            if (isAbortError(primaryError)) throw primaryError;
            const canUseFallback = !(rawSplit.rawAudios.length > 0 && rawSplit.rawImages.length === 0);
            if (!allowAutoFallback || !canUseFallback || !shouldFallbackFromPrimarySD25(primaryError)) {
                throw primaryError;
            }
            console.warn(`[${routeLabel}] 当前线路失败，自动切换至 ${SD25_FALLBACK_MODEL_ID} 兜底线路:`, primaryError);
            const fallbackConfig = resolveSD25FallbackConfig(config);
            return await generateSD25FallbackVideo(fallbackConfig, prompt, aspectRatio, "720p", fallbackDuration, inputMedia || [], options);
        }
    }

    if (selectedModelId === SD25_TR_MODEL_ID) {
        const routeLabel = "SD 2.5 (TR)";
        const normalizedPrompt = normalizeSD25Prompt(prompt, routeLabel, SD25_TR_MAX_PROMPT_LENGTH);
        const durationSeconds = parseSD25Duration(duration, 30, routeLabel, 30, 5);
        const normalizedRatio = normalizeSD25Ratio(aspectRatio);

        const { images, videos, audios } = await prepareSD25TrInputs(inputMedia || []);

        const payload: Record<string, any> = {
            model: selectedModelId,
            prompt: normalizedPrompt,
            duration: durationSeconds,
            aspect_ratio: normalizedRatio,
            resolution: "720p",
        };

        if (images.length > 0) payload.images = images;
        if (videos.length > 0) payload.videos = videos;
        if (audios.length > 0) payload.audios = audios;

        try {
            return await submitAndPollSD25Task(config, payload, routeLabel, resolvedModelName, options?.onTaskCreated, options?.signal);
        } catch (primaryError: any) {
            if (isAbortError(primaryError)) throw primaryError;
            const canUseFallback = !(rawSplit.rawAudios.length > 0 && rawSplit.rawImages.length === 0);
            if (!allowAutoFallback || !canUseFallback || !shouldFallbackFromPrimarySD25(primaryError)) {
                throw primaryError;
            }
            console.warn(`[${routeLabel}] 当前线路失败，自动切换至 ${SD25_FALLBACK_MODEL_ID} 兜底线路:`, primaryError);
            const fallbackConfig = resolveSD25FallbackConfig(config);
            return await generateSD25FallbackVideo(fallbackConfig, prompt, aspectRatio, "720p", fallbackDuration, inputMedia || [], options);
        }
    }

    const isAzRoute = selectedModelId === SD25_AZ_MODEL_ID;

    if (rawSplit.rawVideos.length > 0) {
        if (!allowAutoFallback) {
            throw new Error(`SD 2.5 当前线路（${selectedModelId}）不支持参考视频，请切换至兜底线路（${SD25_FALLBACK_MODEL_ID}）或开启自动切换兜底线路。`);
        }
        const fallbackConfig = resolveSD25FallbackConfig(config);
        return await generateSD25FallbackVideo(fallbackConfig, prompt, aspectRatio, "720p", fallbackDuration, inputMedia || [], options);
    }

    const routeLabel = isAzRoute ? "SD 2.5 (AZ)" : "SD 2.5";
    const normalizedPrompt = normalizeSD25Prompt(
        prompt,
        routeLabel,
        isAzRoute ? SD25_AZ_MAX_PROMPT_LENGTH : SD25_MAX_PROMPT_LENGTH
    );
    const durationSeconds = parseSD25Duration(duration, 5, routeLabel);
    const normalizedRatio = normalizeSD25Ratio(aspectRatio);
    const normalizedResolution = isAzRoute ? "720p" : normalizeSD25PrimaryResolution(resolution);

    const { images, audios } = await prepareSD25PrimaryInputs(inputMedia || [], routeLabel, !isAzRoute);

    const payload: Record<string, any> = {
        model: selectedModelId,
        prompt: normalizedPrompt,
        duration: durationSeconds,
        aspect_ratio: normalizedRatio,
        resolution: normalizedResolution,
    };

    if (isStartEndMode && images.length > 0) {
        payload.first_frame = images[0];
        if (images.length > 1) {
            payload.last_frame = images[images.length - 1];
        }
    } else if (images.length > 0) {
        payload.images = images;
    }

    if (audios.length > 0) payload.audios = audios;

    try {
        return await submitAndPollSD25Task(config, payload, routeLabel, resolvedModelName, options?.onTaskCreated, options?.signal);
    } catch (primaryError: any) {
        if (isAbortError(primaryError)) throw primaryError;
        const canUseFallback = !(rawSplit.rawAudios.length > 0 && rawSplit.rawImages.length === 0);
        if (!allowAutoFallback || !canUseFallback || !shouldFallbackFromPrimarySD25(primaryError)) {
            throw primaryError;
        }
        console.warn(`[${routeLabel}] 当前线路失败，自动切换至 ${SD25_FALLBACK_MODEL_ID} 兜底线路:`, primaryError);
        const fallbackConfig = resolveSD25FallbackConfig(config);
        return await generateSD25FallbackVideo(fallbackConfig, prompt, aspectRatio, "720p", fallbackDuration, inputMedia || [], options);
    }
};

export const generateSD25FastVideo = async (
    config: ModelConfig,
    prompt: string,
    aspectRatio: string,
    resolution: string,
    duration: string,
    inputMedia: SD25MediaInput[],
    options?: { onTaskCreated?: OnTaskCreatedCallback; signal?: AbortSignal; modelName?: string }
): Promise<string> => {
    const normalizedPrompt = normalizeSD25Prompt(prompt, "SD 2.5 Fast");
    const durationSeconds = parseSD25Duration(duration, 5, "SD 2.5 Fast");
    const normalizedRatio = normalizeSD25Ratio(aspectRatio);
    const normalizedResolution = normalizeSD25FastResolution(resolution);

    const { images, videos, audios } = await prepareSD25FastInputs(inputMedia || []);

    const payload: Record<string, any> = {
        model: String(config.modelId || SD25_FAST_DEFAULT_MODEL_ID).trim() || SD25_FAST_DEFAULT_MODEL_ID,
        prompt: normalizedPrompt,
        duration: durationSeconds,
        resolution: normalizedResolution,
        aspect_ratio: normalizedRatio,
    };

    if (images.length > 0) payload.images = images;
    if (videos.length > 0) payload.videos = videos;
    if (audios.length > 0) payload.audios = audios;

    return await submitAndPollSD25Task(config, payload, "SD 2.5 Fast", options?.modelName || "SD 2.5 Fast", options?.onTaskCreated, options?.signal);
};

export const generateSD20Video = async (
    config: ModelConfig,
    prompt: string,
    aspectRatio: string,
    resolution: string,
    duration: string,
    inputMedia: SD25MediaInput[],
    options?: { onTaskCreated?: OnTaskCreatedCallback; signal?: AbortSignal; modelName?: string }
): Promise<string> => {
    const selectedModelId = String(config.modelId || SD20_DEFAULT_MODEL_ID).trim() || SD20_DEFAULT_MODEL_ID;
    const isHyRoute = selectedModelId === SD20_HY_MODEL_ID;
    const routeLabel = isHyRoute ? "SD 2.0 (HY)" : "SD 2.0";

    const normalizedPrompt = normalizeSD25Prompt(
        prompt,
        routeLabel,
        isHyRoute ? 100000 : SD20_MAX_PROMPT_LENGTH
    );
    const durationSeconds = parseSD25Duration(duration, 4, routeLabel, 15);
    const normalizedRatio = isHyRoute ? normalizeSD20HyRatio(aspectRatio) : normalizeSD25Ratio(aspectRatio);
    const normalizedResolution = isHyRoute ? "720p" : normalizeSD20Resolution(resolution);

    const { images, videos, audios } = await prepareSD20Inputs(inputMedia || []);

    const payload: Record<string, any> = {
        model: selectedModelId,
        prompt: normalizedPrompt,
        duration: durationSeconds,
        resolution: normalizedResolution,
        aspect_ratio: normalizedRatio,
    };

    if (images.length > 0) payload.images = images;
    if (videos.length > 0) payload.videos = videos;
    if (audios.length > 0) payload.audios = audios;

    return await submitAndPollSD25Task(config, payload, routeLabel, options?.modelName || "SD 2.0", options?.onTaskCreated, options?.signal);
};

export const generateSD20FastVideo = async (
    config: ModelConfig,
    prompt: string,
    aspectRatio: string,
    resolution: string,
    duration: string,
    inputMedia: SD25MediaInput[],
    isStartEndMode: boolean = false,
    options?: { onTaskCreated?: OnTaskCreatedCallback; signal?: AbortSignal; modelName?: string }
): Promise<string> => {
    const normalizedPrompt = normalizeSD25Prompt(prompt, "SD 2.0 Fast", SD25_MAX_PROMPT_LENGTH);
    const durationSeconds = parseSD25Duration(duration, 5, "SD 2.0 Fast", 15);
    const normalizedRatio = normalizeSD20FastRatio(aspectRatio);
    const normalizedResolution = normalizeSD20FastResolution(resolution);

    const { images, audios } = await prepareSD20FastInputs(inputMedia || []);

    const payload: Record<string, any> = {
        model: String(config.modelId || SD20_FAST_DEFAULT_MODEL_ID).trim() || SD20_FAST_DEFAULT_MODEL_ID,
        prompt: normalizedPrompt,
        duration: durationSeconds,
        aspect_ratio: normalizedRatio,
        resolution: normalizedResolution,
    };

    if (isStartEndMode && images.length > 0) {
        payload.first_frame = images[0];
        if (images.length > 1) {
            payload.last_frame = images[images.length - 1];
        }
    } else if (images.length > 0) {
        payload.images = images;
    }

    if (audios.length > 0) payload.audios = audios;

    return await submitAndPollSD25Task(config, payload, "SD 2.0 Fast", options?.modelName || "SD 2.0 Fast", options?.onTaskCreated, options?.signal);
};
