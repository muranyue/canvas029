import type { PendingGenerationTask } from "../../../types";
import { ModelConfig, type OnTaskCreatedCallback, type PollTaskOptions } from "../types";
import { constructUrl, fetchThirdParty } from "../network";
import { isAbortError, sleepWithAbort, throwIfAborted } from "../taskUtils";
import { uploadImageSourceToImgbb } from "./sd2Assets";
import { isTemporaryAudioUrlUsable, uploadAudioToTmpFiles } from "../../tmpFilesAudio";
import { checkRoutesStatus, type SD25RouteOption, type SD25RouteProbeResult } from "./sd25";

const HAPPYWAN_DEFAULT_BASE_URL = "https://maxforai.top";
export const HAPPYWAN_PRIMARY_MODEL_ID = "HJ-Happywan";
export const HAPPYWAN_PER_SECOND_MODEL_ID = "HJ-Happywan-秒";
export const HAPPYWAN_PER_SECOND_MAX_DURATION_SEC = 25;
export const HAPPYWAN_MO_MODEL_ID = "MO-happy-wan";
const HAPPYWAN_DEFAULT_MODEL_ID = HAPPYWAN_PRIMARY_MODEL_ID;
const HAPPYWAN_PRIME_DEFAULT_MODEL_ID = "DM-Happywan-prime";
const HAPPYWAN_DEFAULT_CREATE_ENDPOINT = "/v1/videos";
const HAPPYWAN_DEFAULT_QUERY_ENDPOINT = "/v1/videos/{task_id}";
const HAPPYWAN_DEFAULT_DOWNLOAD_ENDPOINT = "/v1/v/{task_id}";

const HAPPYWAN_ALLOWED_RESOLUTIONS = new Set(["480p", "720p", "1080p"]);
const HAPPYWAN_MO_ALLOWED_RESOLUTIONS = new Set(["720p", "1080p"]);
const HAPPYWAN_ALLOWED_RATIOS = new Set(["16:9", "9:16", "4:3", "3:4", "1:1", "21:9", "adaptive"]);
const HAPPYWAN_PRIME_ALLOWED_RATIOS = new Set(["16:9", "9:16", "1:1", "4:3", "3:4", "21:9"]);
const HAPPYWAN_MAX_PROMPT_LENGTH = 25000;
const HAPPYWAN_PER_SECOND_MAX_PROMPT_LENGTH = 20000;
const HAPPYWAN_MO_MAX_PROMPT_LENGTH = 30000;
const HAPPYWAN_MAX_IMAGES = 50;
const HAPPYWAN_MAX_VIDEOS = 10;
const HAPPYWAN_MAX_AUDIOS = 10;
const HAPPYWAN_MAX_MIXED = 70;
const HAPPYWAN_MIN_REF_DURATION_SEC = 2;
const HAPPYWAN_MAX_REF_DURATION_SEC = 45;
const HAPPYWAN_PROBE_TIMEOUT_MS = 3000;
const HAPPYWAN_IMAGE_UPLOAD_CONCURRENCY = 4;

const HAPPYWAN_POLL_INTERVAL_INITIAL_MS = 25_000;
const HAPPYWAN_POLL_INTERVAL_MEDIUM_MS = 15_000;
const HAPPYWAN_POLL_INTERVAL_LATE_MS = 10_000;
const HAPPYWAN_POLL_INITIAL_PHASE_MS = 5 * 60 * 1000;
const HAPPYWAN_POLL_MEDIUM_PHASE_MS = 15 * 60 * 1000;
export const HAPPYWAN_MAX_POLL_DURATION_MS = 60 * 60 * 1000;
const HAPPYWAN_POLL_REQUEST_TIMEOUT_MS = 20_000;
const HAPPYWAN_MAX_CONSECUTIVE_POLL_ERRORS = 20;

export const getHappyWanPollIntervalMs = (elapsedMs: number): number => {
    if (elapsedMs < HAPPYWAN_POLL_INITIAL_PHASE_MS) return HAPPYWAN_POLL_INTERVAL_INITIAL_MS;
    if (elapsedMs < HAPPYWAN_POLL_MEDIUM_PHASE_MS) return HAPPYWAN_POLL_INTERVAL_MEDIUM_MS;
    return HAPPYWAN_POLL_INTERVAL_LATE_MS;
};

export const HAPPYWAN_ROUTES: SD25RouteOption[] = [
    {
        id: "primary",
        label: "默认主线路（HJ）",
        badge: "推荐",
        modelId: HAPPYWAN_PRIMARY_MODEL_ID,
        description: "480p/720p/1080p · >25秒走此线路 · 50图/10视频/10音频 · 支持首尾帧与自适应比例",
    },
    {
        id: "per_second",
        label: "按秒计费线路（HJ-秒）",
        badge: "≤25秒强制",
        modelId: HAPPYWAN_PER_SECOND_MODEL_ID,
        description: "480p ¥0.12/s · 720p ¥0.18/s · 1080p ¥0.28/s · 25秒以内自动强制走此线路",
    },
    {
        id: "mo",
        label: "特惠线路（MO）",
        badge: "视频参考不加价",
        modelId: HAPPYWAN_MO_MODEL_ID,
        description: "720p/1080p · >25秒走此线路 · 50图/10视频/10音频 · 720p ¥3.5 / 1080p ¥5",
    },
];

export const checkHappyWanRoutesStatus = async (
    baseUrl: string,
    apiKey: string
): Promise<Record<string, SD25RouteProbeResult>> => {
    return await checkRoutesStatus(baseUrl, apiKey, HAPPYWAN_ROUTES);
};

export interface HappyWanMediaInput {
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
    return `hw-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
};

const normalizeHappyWanPrompt = (
    prompt: string,
    label: string = "HappyWan",
    maxLength: number = HAPPYWAN_MAX_PROMPT_LENGTH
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
        throw new Error(`${label} prompt is required.`);
    }
    if (normalized.length > maxLength) {
        throw new Error(`${label} prompt exceeds the ${maxLength}-character limit.`);
    }
    return normalized;
};

export const parseHappyWanDurationSeconds = (
    duration: string | number | undefined,
    defaultSeconds: number = 5
): number => {
    const parsed = typeof duration === "number" ? Math.trunc(duration) : parseInt(String(duration || "").trim(), 10);
    if (!Number.isFinite(parsed)) return defaultSeconds;
    return Math.min(45, Math.max(4, parsed));
};

export const resolveHappyWanEffectiveModelId = (
    configuredModelId: string | undefined,
    duration: string | number | undefined
): string => {
    const normalizedConfigured = String(configuredModelId || HAPPYWAN_DEFAULT_MODEL_ID).trim() || HAPPYWAN_DEFAULT_MODEL_ID;
    const defaultSeconds = normalizedConfigured === HAPPYWAN_MO_MODEL_ID ? 4 : 5;
    const durationSeconds = parseHappyWanDurationSeconds(duration, defaultSeconds);
    if (durationSeconds <= HAPPYWAN_PER_SECOND_MAX_DURATION_SEC) {
        return HAPPYWAN_PER_SECOND_MODEL_ID;
    }
    return normalizedConfigured;
};

const normalizeHappyWanResolution = (resolution: string): string => {
    const normalized = String(resolution || "").trim().toLowerCase();
    return HAPPYWAN_ALLOWED_RESOLUTIONS.has(normalized) ? normalized : "720p";
};

const normalizeHappyWanMoResolution = (resolution: string): string => {
    const normalized = String(resolution || "").trim().toLowerCase();
    return HAPPYWAN_MO_ALLOWED_RESOLUTIONS.has(normalized) ? normalized : "720p";
};

const normalizeHappyWanRatio = (aspectRatio: string, allowedRatios: Set<string>): string => {
    const value = String(aspectRatio || "").trim();
    return allowedRatios.has(value) ? value : "16:9";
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
    if (mime.includes("ogg")) return "ogg";
    if (mime.includes("flac")) return "flac";
    if (mime.includes("aac")) return "aac";
    if (mime.includes("mp4") || mime.includes("m4a")) return "m4a";
    return "mp3";
};

const fetchLocalSourceAsFile = async (src: string, kind: "video" | "audio", index: number): Promise<File> => {
    const response = await fetch(src);
    if (!response.ok) {
        throw new Error(`Failed to read local ${kind} source (${response.status}).`);
    }
    const blob = await response.blob();
    const fallbackMime = kind === "video" ? "video/mp4" : "audio/mpeg";
    const mimeType = blob.type || fallbackMime;
    const ext = inferMediaExtension(mimeType, kind);
    return new File([blob], `happywan-${kind}-${Date.now()}-${index}.${ext}`, { type: mimeType });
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

const classifyMediaKind = (input: HappyWanMediaInput): "image" | "video" | "audio" => {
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

        const timerId = window.setTimeout(() => finish(null), HAPPYWAN_PROBE_TIMEOUT_MS);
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
    item: HappyWanMediaInput,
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

const prepareHappyWanInputs = async (
    inputs: HappyWanMediaInput[],
    options: { label: string; validateDurations: boolean; enforceVideoMinSec?: boolean }
): Promise<{ images: string[]; videos: string[]; audios: string[] }> => {
    const { label, validateDurations, enforceVideoMinSec = true } = options;
    const rawImages: string[] = [];
    const rawVideos: HappyWanMediaInput[] = [];
    const rawAudios: HappyWanMediaInput[] = [];
    let totalCount = 0;

    for (const input of inputs || []) {
        if (totalCount >= HAPPYWAN_MAX_MIXED) break;
        const src = String(input?.src || "").trim();
        if (!src && !(input?.audioFile instanceof File)) continue;

        const kind = classifyMediaKind(input);
        if (kind === "image") {
            if (rawImages.length >= HAPPYWAN_MAX_IMAGES) continue;
            rawImages.push(src);
            totalCount++;
        } else if (kind === "video") {
            if (rawVideos.length >= HAPPYWAN_MAX_VIDEOS) continue;
            rawVideos.push({ ...input, src });
            totalCount++;
        } else {
            if (rawAudios.length >= HAPPYWAN_MAX_AUDIOS) continue;
            rawAudios.push({ ...input, src });
            totalCount++;
        }
    }

    if (validateDurations && (rawVideos.length > 0 || rawAudios.length > 0)) {
        const [videoDurations, audioDurations] = await Promise.all([
            Promise.all(rawVideos.map((item) => probeItemDuration(item, "video"))),
            Promise.all(rawAudios.map((item) => probeItemDuration(item, "audio"))),
        ]);

        let totalVideoSeconds = 0;
        for (let i = 0; i < videoDurations.length; i++) {
            const d = videoDurations[i];
            if (d === null) continue;
            if (d < (enforceVideoMinSec ? HAPPYWAN_MIN_REF_DURATION_SEC : 0) || d > HAPPYWAN_MAX_REF_DURATION_SEC) {
                throw new Error(`${label} reference video #${i + 1} duration (${d.toFixed(1)}s) must be between ${enforceVideoMinSec ? HAPPYWAN_MIN_REF_DURATION_SEC : 0}s and ${HAPPYWAN_MAX_REF_DURATION_SEC}s.`);
            }
            totalVideoSeconds += d;
        }
        if (totalVideoSeconds > HAPPYWAN_MAX_REF_DURATION_SEC) {
            throw new Error(`${label} total reference video duration (${totalVideoSeconds.toFixed(1)}s) cannot exceed ${HAPPYWAN_MAX_REF_DURATION_SEC}s.`);
        }

        let totalAudioSeconds = 0;
        for (let i = 0; i < audioDurations.length; i++) {
            const d = audioDurations[i];
            if (d === null) continue;
            if (d < HAPPYWAN_MIN_REF_DURATION_SEC || d > HAPPYWAN_MAX_REF_DURATION_SEC) {
                throw new Error(`${label} reference audio #${i + 1} duration (${d.toFixed(1)}s) must be between ${HAPPYWAN_MIN_REF_DURATION_SEC}s and ${HAPPYWAN_MAX_REF_DURATION_SEC}s.`);
            }
            totalAudioSeconds += d;
        }
        if (totalAudioSeconds > HAPPYWAN_MAX_REF_DURATION_SEC) {
            throw new Error(`${label} total reference audio duration (${totalAudioSeconds.toFixed(1)}s) cannot exceed ${HAPPYWAN_MAX_REF_DURATION_SEC}s.`);
        }
    }

    const images = rawImages.length > 0
        ? await runWithConcurrency(rawImages, HAPPYWAN_IMAGE_UPLOAD_CONCURRENCY, async (src) => {
            if (isPublicHttps443Url(src)) return src;
            const uploadedUrl = await uploadImageSourceToImgbb(src);
            if (!isPublicHttps443Url(uploadedUrl)) {
                throw new Error(`${label} reference images must resolve to a public HTTPS (port 443) URL.`);
            }
            return uploadedUrl;
        })
        : [];

    const videos = await Promise.all(
        rawVideos.map(async (item, index) => {
            if (isPublicHttps443Url(item.src)) return item.src;
            if (item.src.startsWith("blob:") || item.src.startsWith("data:video/")) {
                const file = await fetchLocalSourceAsFile(item.src, "video", index + 1);
                const uploaded = await uploadAudioToTmpFiles(file);
                if (!isPublicHttps443Url(uploaded.url)) {
                    throw new Error(`${label} reference videos must resolve to a public HTTPS (port 443) URL.`);
                }
                return uploaded.url;
            }
            throw new Error(`${label} reference videos must be public HTTPS (port 443) direct URLs.`);
        })
    );

    const audios = await Promise.all(
        rawAudios.map(async (item, index) => {
            const hasLocalAudio = item.audioFile instanceof Blob;
            if (isPublicHttps443Url(item.src) && (!hasLocalAudio || isTemporaryAudioUrlUsable(item.src, item.audioUrlExpiresAt))) {
                return item.src;
            }
            if (hasLocalAudio && item.audioFile) {
                const uploaded = await uploadAudioToTmpFiles(item.audioFile);
                if (!isPublicHttps443Url(uploaded.url)) {
                    throw new Error(`${label} reference audios must resolve to a public HTTPS (port 443) URL.`);
                }
                return uploaded.url;
            }
            if (item.src.startsWith("blob:") || item.src.startsWith("data:audio/")) {
                const file = await fetchLocalSourceAsFile(item.src, "audio", index + 1);
                const uploaded = await uploadAudioToTmpFiles(file);
                if (!isPublicHttps443Url(uploaded.url)) {
                    throw new Error(`${label} reference audios must resolve to a public HTTPS (port 443) URL.`);
                }
                return uploaded.url;
            }
            throw new Error(`${label} reference audios must be public HTTPS (port 443) direct URLs.`);
        })
    );

    return { images, videos, audios };
};

const extractHappyWanTaskId = (payload: any): string => {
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

const extractHappyWanStatus = (payload: any): string => {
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

const extractHappyWanDeliveryStatus = (payload: any): string => {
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

const extractHappyWanError = (payload: any): string => {
    const candidates = [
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
    for (const candidate of candidates) {
        if (typeof candidate === "string" && candidate.trim()) {
            return candidate.trim();
        }
    }
    return "Unknown error";
};

const isAuthenticatedContentEndpoint = (url: string): boolean => {
    return /\/videos\/[^/]+\/content(?:[?#]|$)/i.test(url);
};

const extractHappyWanPlayableUrl = (payload: any, baseUrl: string): string => {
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

export const pollHappyWanTask = async (
    config: ModelConfig,
    task: PendingGenerationTask,
    options?: PollTaskOptions
): Promise<string> => {
    const label = task.label || "HappyWan";
    const baseUrl = String(task.baseUrl || config.baseUrl || HAPPYWAN_DEFAULT_BASE_URL).trim() || HAPPYWAN_DEFAULT_BASE_URL;
    const queryUrl = task.queryUrl || buildTaskEndpointUrl(baseUrl, config.queryEndpoint || HAPPYWAN_DEFAULT_QUERY_ENDPOINT, task.taskId);
    const fallbackDownloadUrl = task.downloadUrl || buildTaskEndpointUrl(
        baseUrl,
        task.downloadEndpoint || config.downloadEndpoint || HAPPYWAN_DEFAULT_DOWNLOAD_ENDPOINT,
        task.taskId
    );
    const signal = options?.signal;
    const maxDurationMs = task.maxDurationMs || HAPPYWAN_MAX_POLL_DURATION_MS;
    const pollStartedAt = task.createdAt || Date.now();

    let consecutiveErrors = 0;
    let firstPoll = true;

    while (firstPoll || Date.now() - pollStartedAt < maxDurationMs) {
        throwIfAborted(signal);
        const elapsedMs = Math.max(0, Date.now() - pollStartedAt);
        const waitMs = firstPoll && options?.immediateFirstPoll
            ? 400
            : Math.min(
                getHappyWanPollIntervalMs(elapsedMs),
                Math.max(1000, maxDurationMs - elapsedMs)
            );
        firstPoll = false;
        await sleepWithAbort(waitMs, signal);

        let check: any;
        try {
            check = await fetchThirdParty(queryUrl, "GET", null, config, {
                timeout: HAPPYWAN_POLL_REQUEST_TIMEOUT_MS,
                extraHeaders: {
                    Accept: "application/json",
                },
            });
            consecutiveErrors = 0;
        } catch (error: any) {
            if (isAbortError(error)) throw error;
            if (error?.status === 429) {
                const backoffMs = getHappyWanPollIntervalMs(Math.max(0, Date.now() - pollStartedAt));
                await sleepWithAbort(backoffMs, signal);
                continue;
            }
            if (error?.isNonRetryable && error?.status !== 404) {
                throw error;
            }
            consecutiveErrors++;
            if (consecutiveErrors >= HAPPYWAN_MAX_CONSECUTIVE_POLL_ERRORS) {
                throw error;
            }
            continue;
        }

        throwIfAborted(signal);
        const status = extractHappyWanStatus(check);
        const deliveryStatus = extractHappyWanDeliveryStatus(check);

        if (
            ["failed", "failure", "error", "cancelled", "canceled", "expired"].includes(status) ||
            ["failed", "error", "expired"].includes(deliveryStatus)
        ) {
            throw new Error(`${label} failed: ${extractHappyWanError(check)}`);
        }

        if (deliveryStatus) {
            if (deliveryStatus === "ready") {
                return extractHappyWanPlayableUrl(check, baseUrl) || fallbackDownloadUrl;
            }
            continue;
        }

        if (["completed", "succeeded", "success", "finished", "ok"].includes(status)) {
            return extractHappyWanPlayableUrl(check, baseUrl) || fallbackDownloadUrl;
        }
    }

    throw new Error(`${label} generation timed out after ${Math.round(maxDurationMs / 60000)} minutes (task_id: ${task.taskId})`);
};

const submitAndPollHappyWanTask = async (
    config: ModelConfig,
    payload: Record<string, any>,
    label: string,
    modelName: string = "HappyWan",
    onTaskCreated?: OnTaskCreatedCallback,
    signal?: AbortSignal
): Promise<string> => {
    const baseUrl = String(config.baseUrl || HAPPYWAN_DEFAULT_BASE_URL).trim() || HAPPYWAN_DEFAULT_BASE_URL;
    const createEndpoint = String(config.endpoint || HAPPYWAN_DEFAULT_CREATE_ENDPOINT).trim() || HAPPYWAN_DEFAULT_CREATE_ENDPOINT;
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

    const createDeliveryStatus = extractHappyWanDeliveryStatus(createResponse);
    if (createDeliveryStatus === "ready") {
        const readyUrl = extractHappyWanPlayableUrl(createResponse, baseUrl);
        if (readyUrl) return readyUrl;
    }

    const taskId = extractHappyWanTaskId(createResponse);
    if (!taskId) {
        const status = extractHappyWanStatus(createResponse);
        if (["failed", "failure", "error", "cancelled", "canceled", "expired"].includes(status)) {
            throw new Error(`${label} failed: ${extractHappyWanError(createResponse)}`);
        }
        throw new Error(`${label} did not return task_id: ${JSON.stringify(createResponse)}`);
    }

    const pollPath = String(createResponse?.poll_path || createResponse?.data?.poll_path || "").trim();
    const queryUrl = pollPath
        ? constructUrl(baseUrl, pollPath)
        : buildTaskEndpointUrl(baseUrl, config.queryEndpoint || HAPPYWAN_DEFAULT_QUERY_ENDPOINT, taskId);
    const fallbackDownloadUrl = buildTaskEndpointUrl(
        baseUrl,
        config.downloadEndpoint || HAPPYWAN_DEFAULT_DOWNLOAD_ENDPOINT,
        taskId
    );

    const pendingTask: PendingGenerationTask = {
        taskId,
        provider: "happywan",
        kind: "VIDEO",
        modelName,
        modelId: String(payload.model || config.modelId || "").trim() || undefined,
        label,
        baseUrl,
        queryUrl,
        downloadUrl: fallbackDownloadUrl,
        downloadEndpoint: config.downloadEndpoint || HAPPYWAN_DEFAULT_DOWNLOAD_ENDPOINT,
        createdAt: Date.now(),
        maxDurationMs: HAPPYWAN_MAX_POLL_DURATION_MS,
    };
    onTaskCreated?.(pendingTask);

    return await pollHappyWanTask(config, pendingTask, { signal });
};

export const generateHappyWanVideo = async (
    config: ModelConfig,
    prompt: string,
    aspectRatio: string,
    resolution: string,
    duration: string,
    inputMedia: HappyWanMediaInput[],
    isStartEndMode: boolean = false,
    options?: { onTaskCreated?: OnTaskCreatedCallback; signal?: AbortSignal; modelName?: string }
): Promise<string> => {
    const configuredModelId = String(config.modelId || HAPPYWAN_DEFAULT_MODEL_ID).trim() || HAPPYWAN_DEFAULT_MODEL_ID;
    const durationSeconds = parseHappyWanDurationSeconds(duration, configuredModelId === HAPPYWAN_MO_MODEL_ID ? 4 : 5);
    const selectedModelId = resolveHappyWanEffectiveModelId(configuredModelId, durationSeconds);
    const isPerSecondRoute = selectedModelId === HAPPYWAN_PER_SECOND_MODEL_ID;
    const isMoRoute = selectedModelId === HAPPYWAN_MO_MODEL_ID;
    const routeLabel = isPerSecondRoute ? "HappyWan (按秒)" : isMoRoute ? "HappyWan (MO)" : "HappyWan";

    const normalizedPrompt = normalizeHappyWanPrompt(
        prompt,
        routeLabel,
        isPerSecondRoute
            ? HAPPYWAN_PER_SECOND_MAX_PROMPT_LENGTH
            : isMoRoute
                ? HAPPYWAN_MO_MAX_PROMPT_LENGTH
                : HAPPYWAN_MAX_PROMPT_LENGTH
    );
    const normalizedRatio = normalizeHappyWanRatio(
        aspectRatio,
        isMoRoute ? HAPPYWAN_PRIME_ALLOWED_RATIOS : HAPPYWAN_ALLOWED_RATIOS
    );
    const normalizedResolution = isMoRoute
        ? normalizeHappyWanMoResolution(resolution)
        : normalizeHappyWanResolution(resolution);

    const { images, videos, audios } = await prepareHappyWanInputs(inputMedia || [], {
        label: routeLabel,
        validateDurations: true,
        enforceVideoMinSec: !isMoRoute,
    });

    const payload: Record<string, any> = {
        model: selectedModelId,
        prompt: normalizedPrompt,
        duration: durationSeconds,
        aspect_ratio: normalizedRatio,
        resolution: normalizedResolution,
    };

    if (!isMoRoute && isStartEndMode && images.length > 0) {
        payload.first_frame = images[0];
        if (images.length > 1) {
            payload.last_frame = images[images.length - 1];
        }
    } else if (images.length > 0) {
        payload.images = images;
    }

    if (videos.length > 0) payload.videos = videos;
    if (audios.length > 0) payload.audios = audios;

    return await submitAndPollHappyWanTask(
        config,
        payload,
        routeLabel,
        options?.modelName || "HappyWan",
        options?.onTaskCreated,
        options?.signal
    );
};

export const generateHappyWanPrimeVideo = async (
    config: ModelConfig,
    prompt: string,
    aspectRatio: string,
    resolution: string,
    duration: string,
    inputMedia: HappyWanMediaInput[],
    options?: { onTaskCreated?: OnTaskCreatedCallback; signal?: AbortSignal; modelName?: string }
): Promise<string> => {
    const normalizedPrompt = normalizeHappyWanPrompt(prompt, "HappyWan Prime");
    const durationSeconds = parseHappyWanDurationSeconds(duration);
    const normalizedRatio = normalizeHappyWanRatio(aspectRatio, HAPPYWAN_PRIME_ALLOWED_RATIOS);
    const normalizedResolution = String(resolution || "720p").trim() || "720p";

    const { images, videos, audios } = await prepareHappyWanInputs(inputMedia || [], {
        label: "HappyWan Prime",
        validateDurations: false,
    });

    const payload: Record<string, any> = {
        model: String(config.modelId || HAPPYWAN_PRIME_DEFAULT_MODEL_ID).trim() || HAPPYWAN_PRIME_DEFAULT_MODEL_ID,
        prompt: normalizedPrompt,
        duration: durationSeconds,
        aspect_ratio: normalizedRatio,
        resolution: normalizedResolution,
    };

    if (images.length > 0) payload.images = images;
    if (videos.length > 0) payload.videos = videos;
    if (audios.length > 0) payload.audios = audios;

    return await submitAndPollHappyWanTask(
        config,
        payload,
        "HappyWan Prime",
        options?.modelName || "HappyWan Prime",
        options?.onTaskCreated,
        options?.signal
    );
};
