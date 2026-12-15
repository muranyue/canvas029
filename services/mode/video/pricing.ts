import { SD20_HY_MODEL_ID, SD25_AZ_MODEL_ID, SD25_FALLBACK_MODEL_ID, SD25_MF_MODEL_ID, SD25_TR_MODEL_ID } from "./sd25";
import {
    HAPPYWAN_MO_MODEL_ID,
    HAPPYWAN_PER_SECOND_MAX_DURATION_SEC,
    HAPPYWAN_PER_SECOND_MODEL_ID,
    parseHappyWanDurationSeconds,
    resolveHappyWanEffectiveModelId,
} from "./happywan";

export interface VideoPriceEstimate {
    unitPrice: number;
    totalPrice: number;
    displayText: string;
    tooltip: string;
    hasApproxVideoSurcharge?: boolean;
}

export interface VideoPriceEstimateParams {
    modelName: string;
    resolution?: string;
    duration?: string;
    count?: number;
    hasVideoInput?: boolean;
    totalRefVideoSeconds?: number | null;
    sd20ModelId?: string;
    sd25ModelId?: string;
    sd25FallbackEnabled?: boolean;
    happyWanModelId?: string;
}

const VIDEO_DURATION_CACHE = new Map<string, number | null>();
const PROBE_TIMEOUT_MS = 3000;

export const formatYuan = (amount: number): string => {
    if (!Number.isFinite(amount)) return "0";
    const rounded = Math.round(amount * 100) / 100;
    return String(Number(rounded.toFixed(2)));
};

const probeSingleVideoDuration = (src: string): Promise<number | null> => {
    if (!src) return Promise.resolve(null);
    if (VIDEO_DURATION_CACHE.has(src)) {
        return Promise.resolve(VIDEO_DURATION_CACHE.get(src) ?? null);
    }
    if (typeof document === "undefined") {
        return Promise.resolve(null);
    }

    return new Promise((resolve) => {
        const video = document.createElement("video");
        let settled = false;

        const finish = (value: number | null) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            video.removeEventListener("loadedmetadata", onLoadedMetadata);
            video.removeEventListener("error", onError);
            try {
                video.src = "";
                video.load();
            } catch {
                // Ignore cleanup failure
            }
            VIDEO_DURATION_CACHE.set(src, value);
            resolve(value);
        };

        const onLoadedMetadata = () => {
            const d = Number(video.duration);
            finish(Number.isFinite(d) && d > 0 ? d : null);
        };

        const onError = () => finish(null);

        const timer = setTimeout(() => finish(null), PROBE_TIMEOUT_MS);
        video.preload = "metadata";
        video.muted = true;
        video.addEventListener("loadedmetadata", onLoadedMetadata);
        video.addEventListener("error", onError);
        video.src = src;
    });
};

export const probeReferenceVideoTotalSeconds = async (videoUrls: string[]): Promise<number | null> => {
    if (!Array.isArray(videoUrls) || videoUrls.length === 0) return 0;
    const durations = await Promise.all(videoUrls.map((url) => probeSingleVideoDuration(url)));
    let total = 0;
    for (const d of durations) {
        if (d === null || !Number.isFinite(d) || d <= 0) {
            return null;
        }
        total += d;
    }
    return total;
};

const buildResult = (
    unitPrice: number,
    safeCount: number,
    detail: string,
    hasApproxVideoSurcharge: boolean = false
): VideoPriceEstimate => {
    const totalPrice = unitPrice * safeCount;
    const formattedTotal = formatYuan(totalPrice);
    const displayText = `¥${formattedTotal}${hasApproxVideoSurcharge ? "+" : ""}`;
    const countSuffix = safeCount > 1 ? ` × ${safeCount} 条 = ¥${formattedTotal}${hasApproxVideoSurcharge ? "+" : ""}` : "";
    const tooltip = `公开参考价：${detail}${countSuffix}（实际扣费以账号折扣与冻结账单为准）`;

    return {
        unitPrice,
        totalPrice,
        displayText,
        tooltip,
        ...(hasApproxVideoSurcharge ? { hasApproxVideoSurcharge: true } : {}),
    };
};

export const getPublishedVideoPriceEstimate = ({
    modelName,
    resolution,
    duration,
    count = 1,
    hasVideoInput = false,
    totalRefVideoSeconds = null,
    sd20ModelId,
    sd25ModelId,
    sd25FallbackEnabled = true,
    happyWanModelId,
}: VideoPriceEstimateParams): VideoPriceEstimate | null => {
    const safeCount = Math.max(1, Math.floor(Number(count) || 1));
    const normalizedRes = String(resolution || "").trim().toLowerCase();

    if (modelName === "SD 2.5") {
        const normalizedSd25ModelId = String(sd25ModelId || "").trim();
        const isFallbackRoute = normalizedSd25ModelId === SD25_FALLBACK_MODEL_ID;
        const isAzRoute = normalizedSd25ModelId === SD25_AZ_MODEL_ID;
        const isMfRoute = normalizedSd25ModelId === SD25_MF_MODEL_ID;
        const isTrRoute = normalizedSd25ModelId === SD25_TR_MODEL_ID;
        const isAutoFallbackForVideo = !isFallbackRoute && !isMfRoute && !isTrRoute && !!hasVideoInput && sd25FallbackEnabled !== false;

        if (isFallbackRoute || isAutoFallbackForVideo) {
            const detail = isAutoFallbackForVideo
                ? "SD 2.5 含参考视频自动切换兜底线路（XB-SD2.5-30参 · 720p）¥5.5/次"
                : "SD 2.5 兜底线路（XB-SD2.5-30参 · 720p）¥5.5/次";
            return buildResult(5.5, safeCount, detail);
        }

        if (isAzRoute) {
            return buildResult(5.8, safeCount, "SD 2.5 官转线路（AZ-SD2.5 · 720p）¥5.8/次");
        }

        if (isTrRoute) {
            return buildResult(4.5, safeCount, "SD 2.5 长提示词全能（TR-sd2.5 · 720p）¥4.5/次");
        }

        if (isMfRoute) {
            const effectiveRes = normalizedRes === "720p" || normalizedRes === "1080p" ? normalizedRes : "480p";
            const mfPriceMap: Record<string, number> = {
                "480p": 3.5,
                "720p": 4.5,
                "1080p": 6.5,
            };
            const unitPrice = mfPriceMap[effectiveRes];
            return buildResult(unitPrice, safeCount, `SD 2.5 全能线路（MF-seedance-2.5 · ${effectiveRes}）¥${formatYuan(unitPrice)}/次`);
        }

        const effectiveRes = normalizedRes === "480p" || normalizedRes === "1080p" ? normalizedRes : "720p";
        const priceMap: Record<string, number> = {
            "480p": 3.2,
            "720p": 4.5,
            "1080p": 11,
        };
        const unitPrice = priceMap[effectiveRes];
        return buildResult(unitPrice, safeCount, `SD 2.5 主线路（特惠HJ-seedance2.5- · ${effectiveRes}）¥${formatYuan(unitPrice)}/次`);
    }

    if (modelName === "SD 2.5 Fast") {
        const effectiveRes = normalizedRes === "720p" ? "720p" : "480p";
        const basePrice = 4;
        const unitPrice = hasVideoInput ? basePrice * 2 : basePrice;
        const detail = hasVideoInput
            ? `SD 2.5 Fast（官转sd2.5Flash-条 · ${effectiveRes} · 含参考视频 ×2）¥${formatYuan(unitPrice)}/次`
            : `SD 2.5 Fast（官转sd2.5Flash-条 · ${effectiveRes}）¥${formatYuan(unitPrice)}/次`;
        return buildResult(unitPrice, safeCount, detail);
    }

    if (modelName === "SD 2.0") {
        if (String(sd20ModelId || "").trim() === SD20_HY_MODEL_ID) {
            return buildResult(4, safeCount, "SD 2.0 不卡脸线路（HY-Seedance-2.0-720 · 720p）¥4/次");
        }

        const effectiveRes =
            normalizedRes === "720p" || normalizedRes === "1080p" || normalizedRes === "4k"
                ? normalizedRes
                : "480p";
        const priceMap: Record<string, number> = {
            "480p": 2,
            "720p": 3,
            "1080p": 4,
            "4k": 7,
        };
        const unitPrice = priceMap[effectiveRes];
        const resLabel = effectiveRes === "4k" ? "4K" : effectiveRes;
        return buildResult(unitPrice, safeCount, `SD 2.0（MF-seedance-2.0 · ${resLabel}）¥${formatYuan(unitPrice)}/次`);
    }

    if (modelName === "SD 2.0 Fast") {
        const effectiveRes = normalizedRes === "480p" ? "480p" : "720p";
        const unitPrice = effectiveRes === "480p" ? 0.8 : 1;
        return buildResult(unitPrice, safeCount, `SD 2.0 Fast（HJ-seedance-2.0-fast · ${effectiveRes}）¥${formatYuan(unitPrice)}/次`);
    }

    if (modelName === "HappyWan") {
        const effectiveModelId = resolveHappyWanEffectiveModelId(happyWanModelId, duration);
        if (effectiveModelId === HAPPYWAN_PER_SECOND_MODEL_ID) {
            const durationSeconds = parseHappyWanDurationSeconds(duration, 5);
            const effectiveRes = normalizedRes === "480p" || normalizedRes === "1080p" ? normalizedRes : "720p";
            const perSecondRates: Record<string, number> = {
                "480p": 0.12,
                "720p": 0.18,
                "1080p": 0.28,
            };
            const rate = perSecondRates[effectiveRes];
            const isForcedByDuration = String(happyWanModelId || "").trim() !== HAPPYWAN_PER_SECOND_MODEL_ID;
            const titlePrefix = isForcedByDuration
                ? `HappyWan ≤${HAPPYWAN_PER_SECOND_MAX_DURATION_SEC}s自动按秒线路（${HAPPYWAN_PER_SECOND_MODEL_ID}`
                : `HappyWan 按秒线路（${HAPPYWAN_PER_SECOND_MODEL_ID}`;

            if (!hasVideoInput) {
                const unitPrice = durationSeconds * rate;
                return buildResult(
                    unitPrice,
                    safeCount,
                    `${titlePrefix} · ${effectiveRes} · ${durationSeconds}s × ¥${rate}/s）¥${formatYuan(unitPrice)}/次`
                );
            }

            if (typeof totalRefVideoSeconds === "number" && Number.isFinite(totalRefVideoSeconds) && totalRefVideoSeconds > 0) {
                const refBilledSeconds = Math.ceil(totalRefVideoSeconds);
                const unitPrice = (durationSeconds + refBilledSeconds) * rate;
                return buildResult(
                    unitPrice,
                    safeCount,
                    `${titlePrefix} · ${effectiveRes} · (${durationSeconds}s + 参考视频 ${refBilledSeconds}s) × ¥${rate}/s）¥${formatYuan(unitPrice)}/次`
                );
            }

            const unitPrice = durationSeconds * rate;
            return buildResult(
                unitPrice,
                safeCount,
                `${titlePrefix} · ${effectiveRes} · ${durationSeconds}s × ¥${rate}/s + 参考视频按 ceil(总秒数) × ¥${rate}/秒 加收）`,
                true
            );
        }

        if (effectiveModelId === HAPPYWAN_MO_MODEL_ID) {
            const effectiveRes = normalizedRes === "1080p" ? "1080p" : "720p";
            const unitPrice = effectiveRes === "1080p" ? 5 : 3.5;
            const note = hasVideoInput ? " · 参考视频不加价" : "";
            return buildResult(
                unitPrice,
                safeCount,
                `HappyWan 特惠线路（MO-happy-wan · ${effectiveRes}${note}）¥${formatYuan(unitPrice)}/次`
            );
        }

        const effectiveRes = normalizedRes === "480p" || normalizedRes === "1080p" ? normalizedRes : "720p";
        const specMap: Record<string, { base: number; rate: number }> = {
            "480p": { base: 3, rate: 0.096 },
            "720p": { base: 5, rate: 0.144 },
            "1080p": { base: 8, rate: 0.24 },
        };
        const { base, rate } = specMap[effectiveRes];

        if (!hasVideoInput) {
            return buildResult(base, safeCount, `HappyWan（HJ-Happywan · ${effectiveRes}）¥${formatYuan(base)}/次`);
        }

        if (typeof totalRefVideoSeconds === "number" && Number.isFinite(totalRefVideoSeconds) && totalRefVideoSeconds > 0) {
            const billedSeconds = Math.ceil(totalRefVideoSeconds);
            const unitPrice = base + billedSeconds * rate;
            return buildResult(
                unitPrice,
                safeCount,
                `HappyWan（${effectiveRes} 基础 ¥${formatYuan(base)} + 参考视频 ${billedSeconds}s × ¥${rate}/s）¥${formatYuan(unitPrice)}/次`
            );
        }

        return buildResult(
            base,
            safeCount,
            `HappyWan（${effectiveRes} 基础 ¥${formatYuan(base)} + 参考视频按 ceil(总秒数) × ¥${rate}/秒 加收）`,
            true
        );
    }

    if (modelName === "HappyWan Prime") {
        return buildResult(5.5, safeCount, "HappyWan Prime（DM-Happywan-prime · 720p）¥5.5/次");
    }

    return null;
};

export const getPublishedImagePriceEstimate = (
    modelName: string,
    count: number = 1
): VideoPriceEstimate | null => {
    const safeCount = Math.max(1, Math.floor(Number(count) || 1));
    if (modelName === "Seedream 5.5") {
        return buildResult(0.09, safeCount, "Seedream 5.5（YB-Seedream-5.5 · 2K）¥0.09/次");
    }
    return null;
};
