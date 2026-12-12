import { ModelConfig } from "../types";
import { constructUrl, fetchThirdParty } from "../network";
import { uploadImageSourceToImgbb } from "../video/sd2Assets";

const SEEDREAM55_DEFAULT_BASE_URL = "https://maxforai.top";
const SEEDREAM55_DEFAULT_MODEL_ID = "YB-Seedream-5.5";
const SEEDREAM55_DEFAULT_ENDPOINT = "/v1/images/generations";
const SEEDREAM55_ALLOWED_RATIOS = new Set(["16:9", "9:16", "21:9"]);
const SEEDREAM55_MAX_PROMPT_LENGTH = 1900;
const SEEDREAM55_MAX_IMAGES = 10;
const SEEDREAM55_UPLOAD_CONCURRENCY = 4;

const generateIdempotencyKey = (): string => {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
        return crypto.randomUUID();
    }
    return `seedream55-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
};

const isPrivateOrLocalHostname = (hostname: string): boolean => {
    const host = String(hostname || "").trim().toLowerCase();
    if (!host) return true;
    if (
        host === "localhost" ||
        host === "127.0.0.1" ||
        host === "0.0.0.0" ||
        host === "::1" ||
        host === "[::1]" ||
        host.endsWith(".local")
    ) {
        return true;
    }
    if (/^10\./.test(host) || /^192\.168\./.test(host) || /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)) {
        return true;
    }
    return false;
};

const isPublicHttpsUrl = (value: string): boolean => {
    try {
        const parsed = new URL(value);
        if (parsed.protocol !== "https:") return false;
        if (parsed.port && parsed.port !== "443") return false;
        return !isPrivateOrLocalHostname(parsed.hostname);
    } catch {
        return false;
    }
};

const mapWithConcurrency = async <T, R>(
    items: T[],
    concurrency: number,
    mapper: (item: T, index: number) => Promise<R>
): Promise<R[]> => {
    if (items.length === 0) return [];
    const results: R[] = new Array(items.length);
    let cursor = 0;

    const worker = async () => {
        while (cursor < items.length) {
            const idx = cursor++;
            results[idx] = await mapper(items[idx], idx);
        }
    };

    await Promise.all(
        Array.from({ length: Math.min(concurrency, items.length) }, () => worker())
    );
    return results;
};

const resolveSeedream55Images = async (inputImages: string[]): Promise<string[]> => {
    const validInputs = (inputImages || [])
        .map((src) => String(src || "").trim())
        .filter(Boolean);

    if (validInputs.length > SEEDREAM55_MAX_IMAGES) {
        throw new Error(`Seedream 5.5 最多支持 ${SEEDREAM55_MAX_IMAGES} 张参考图片，当前传入 ${validInputs.length} 张。`);
    }
    if (validInputs.length === 0) return [];

    return await mapWithConcurrency(
        validInputs,
        SEEDREAM55_UPLOAD_CONCURRENCY,
        async (src, index) => {
            if (isPublicHttpsUrl(src)) {
                return src;
            }
            const uploadedUrl = await uploadImageSourceToImgbb(src);
            if (!isPublicHttpsUrl(uploadedUrl)) {
                throw new Error(`Seedream 5.5 第 ${index + 1} 张参考图必须为公网 HTTPS（443 端口）链接。`);
            }
            return uploadedUrl;
        }
    );
};

const extractGeneratedImageUrls = (payload: any): string[] => {
    const urls: string[] = [];
    const append = (candidate?: string) => {
        if (!candidate || typeof candidate !== "string") return;
        const trimmed = candidate.trim();
        if (trimmed && !urls.includes(trimmed)) {
            urls.push(trimmed);
        }
    };

    const appendItem = (item: any) => {
        if (!item) return;
        if (typeof item === "string") {
            append(item);
            return;
        }
        append(item.url || item.image_url);
        if (typeof item.b64_json === "string" && item.b64_json.trim()) {
            const b64 = item.b64_json.trim();
            append(b64.startsWith("data:") ? b64 : `data:image/png;base64,${b64}`);
        }
    };

    if (Array.isArray(payload?.data)) {
        payload.data.forEach(appendItem);
    }
    if (Array.isArray(payload?.images)) {
        payload.images.forEach(appendItem);
    }
    if (Array.isArray(payload?.data?.images)) {
        payload.data.images.forEach(appendItem);
    }

    append(payload?.url);
    append(payload?.image_url);
    append(payload?.data?.url);
    append(payload?.data?.image_url);
    if (typeof payload?.b64_json === "string" && payload.b64_json.trim()) {
        const b64 = payload.b64_json.trim();
        append(b64.startsWith("data:") ? b64 : `data:image/png;base64,${b64}`);
    }

    return urls;
};

export const generateSeedream55Image = async (
    config: ModelConfig,
    prompt: string,
    aspectRatio: string,
    inputImages: string[] = [],
    count: number = 1
): Promise<string[]> => {
    const normalizedPrompt = String(prompt || "").trim();
    if (!normalizedPrompt) {
        throw new Error("Seedream 5.5 提示词不能为空。");
    }
    if (normalizedPrompt.length > SEEDREAM55_MAX_PROMPT_LENGTH) {
        throw new Error(`Seedream 5.5 提示词长度不能超过 ${SEEDREAM55_MAX_PROMPT_LENGTH} 字符。`);
    }

    const rawRatio = String(aspectRatio || "").trim();
    const normalizedRatio = SEEDREAM55_ALLOWED_RATIOS.has(rawRatio) ? rawRatio : "16:9";
    const resolvedImages = await resolveSeedream55Images(inputImages);

    const baseUrl = String(config.baseUrl || SEEDREAM55_DEFAULT_BASE_URL).trim() || SEEDREAM55_DEFAULT_BASE_URL;
    const endpoint = String(config.endpoint || SEEDREAM55_DEFAULT_ENDPOINT).trim() || SEEDREAM55_DEFAULT_ENDPOINT;
    const url = constructUrl(baseUrl, endpoint);
    const modelId = String(config.modelId || SEEDREAM55_DEFAULT_MODEL_ID).trim() || SEEDREAM55_DEFAULT_MODEL_ID;

    const safeCount = Math.max(1, Math.min(4, Math.floor(Number(count) || 1)));

    const settled = await Promise.allSettled(
        Array.from({ length: safeCount }, async () => {
            const payload: Record<string, any> = {
                model: modelId,
                prompt: normalizedPrompt,
                aspect_ratio: normalizedRatio,
                resolution: "2K",
                n: 1,
                response_format: "url",
            };
            if (resolvedImages.length > 0) {
                payload.images = resolvedImages;
            }

            const response = await fetchThirdParty(url, "POST", payload, config, {
                timeout: 180000,
                retries: 0, // Paid image creation must not auto-retry.
                extraHeaders: {
                    "Idempotency-Key": generateIdempotencyKey(),
                    Accept: "application/json",
                },
            });

            const urls = extractGeneratedImageUrls(response);
            if (urls.length === 0) {
                throw new Error(`Seedream 5.5 未返回图片地址: ${JSON.stringify(response)}`);
            }
            return urls[0];
        })
    );

    const results: string[] = [];
    for (const item of settled) {
        if (item.status === "fulfilled" && item.value) {
            results.push(item.value);
        }
    }

    if (results.length > 0) {
        return results;
    }

    const firstRejected = settled.find((item): item is PromiseRejectedResult => item.status === "rejected");
    if (firstRejected?.reason) {
        throw firstRejected.reason;
    }
    throw new Error("Seedream 5.5 生成失败。");
};
