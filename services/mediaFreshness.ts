const TEMPORARY_HOST_PATTERNS = [
    /(?:^|\.)tmpfiles\.org$/i,
    /(?:^|\.)ibb\.co$/i,
];

const DEFAULT_SIGNED_EXPIRY_MARGIN_MS = 2 * 60 * 1000;
const MEDIA_PROBE_TIMEOUT_MS = 6000;

export type MediaProbeKind = 'image' | 'video' | 'audio';

export interface MediaProbeResult {
    alive: boolean;
    definitive: boolean;
    status?: number;
    contentType?: string;
}

export const isTemporaryHostedUrl = (url?: string): boolean => {
    const trimmed = String(url || '').trim();
    if (!/^https?:\/\//i.test(trimmed)) return false;
    try {
        const hostname = new URL(trimmed).hostname.toLowerCase();
        return TEMPORARY_HOST_PATTERNS.some((pattern) => pattern.test(hostname));
    } catch {
        return false;
    }
};

export const isPublicHttps443MediaUrl = (url?: string): boolean => {
    const trimmed = String(url || '').trim();
    if (!trimmed) return false;
    try {
        const parsed = new URL(trimmed);
        if (parsed.protocol !== 'https:') return false;
        if (parsed.port && parsed.port !== '443') return false;
        const host = parsed.hostname.toLowerCase();
        if (
            !host ||
            host === 'localhost' ||
            host === '127.0.0.1' ||
            host === '0.0.0.0' ||
            host === '::1' ||
            host.endsWith('.local') ||
            /^10\./.test(host) ||
            /^192\.168\./.test(host) ||
            /^169\.254\./.test(host) ||
            /^172\.(1[6-9]|2\d|3[01])\./.test(host)
        ) {
            return false;
        }
        return true;
    } catch {
        return false;
    }
};

const parseAmzOrTosDateMs = (raw: string | null): number | null => {
    if (!raw) return null;
    const match = raw.trim().match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/i);
    if (!match) return null;
    const [, y, mo, d, h, mi, s] = match;
    const ms = Date.UTC(Number(y), Number(mo) - 1, Number(d), Number(h), Number(mi), Number(s));
    return Number.isFinite(ms) ? ms : null;
};

const parseUnixTimestampMs = (raw: string | null): number | null => {
    if (!raw) return null;
    const num = Number(raw.trim());
    if (!Number.isFinite(num) || num <= 0) return null;
    // Heuristic: values < 1e11 are unix seconds, >= 1e11 are unix milliseconds.
    return num < 1e11 ? num * 1000 : num;
};

export const extractSignedUrlExpiryMs = (url?: string): number | null => {
    const trimmed = String(url || '').trim();
    if (!/^https?:\/\//i.test(trimmed)) return null;

    let parsed: URL;
    try {
        parsed = new URL(trimmed);
    } catch {
        return null;
    }

    const params = parsed.searchParams;
    const getCaseInsensitive = (target: string): string | null => {
        const lower = target.toLowerCase();
        for (const [k, v] of params.entries()) {
            if (k.toLowerCase() === lower) return v;
        }
        return null;
    };

    // AWS S3 v4 / R2 / Volcengine TOS / COS v4: X-Amz-Date + X-Amz-Expires (or X-Tos-Date + X-Tos-Expires)
    const amzDateMs = parseAmzOrTosDateMs(getCaseInsensitive('X-Amz-Date'));
    const amzExpiresSec = Number(getCaseInsensitive('X-Amz-Expires'));
    if (amzDateMs !== null && Number.isFinite(amzExpiresSec) && amzExpiresSec > 0) {
        return amzDateMs + amzExpiresSec * 1000;
    }

    const tosDateMs = parseAmzOrTosDateMs(getCaseInsensitive('X-Tos-Date'));
    const tosExpiresSec = Number(getCaseInsensitive('X-Tos-Expires'));
    if (tosDateMs !== null && Number.isFinite(tosExpiresSec) && tosExpiresSec > 0) {
        return tosDateMs + tosExpiresSec * 1000;
    }

    // Tencent COS q-key-time=start;end
    const qKeyTime = getCaseInsensitive('q-key-time');
    if (qKeyTime && qKeyTime.includes(';')) {
        const parts = qKeyTime.split(';');
        const endMs = parseUnixTimestampMs(parts[1] || null);
        if (endMs !== null) return endMs;
    }

    // Aliyun OSS / AWS v2 / CloudFront / generic unix expiry query params
    for (const key of ['Expires', 'expires_at', 'expire', 'exp', 'e']) {
        const candidate = getCaseInsensitive(key);
        const ms = parseUnixTimestampMs(candidate);
        // Only treat realistic post-2020 unix timestamps as absolute expiry times.
        if (ms !== null && ms > 1577836800000) {
            return ms;
        }
    }

    return null;
};

export const isSignedUrlExpiredByQuery = (
    url?: string,
    safetyMarginMs: number = DEFAULT_SIGNED_EXPIRY_MARGIN_MS
): boolean => {
    const expiryMs = extractSignedUrlExpiryMs(url);
    if (expiryMs === null) return false;
    return Date.now() >= expiryMs - safetyMarginMs;
};

export const probeRemoteMediaUrl = async (
    url: string,
    expectedKind: MediaProbeKind
): Promise<MediaProbeResult> => {
    const trimmed = String(url || '').trim();
    if (!/^https?:\/\//i.test(trimmed)) {
        return { alive: false, definitive: true };
    }

    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timeoutId = controller
        ? window.setTimeout(() => controller.abort(), MEDIA_PROBE_TIMEOUT_MS)
        : null;

    try {
        const response = await fetch('/__media_probe', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ url: trimmed, expectedKind }),
            signal: controller?.signal,
        });
        if (!response.ok) {
            return { alive: false, definitive: false, status: response.status };
        }
        const payload = await response.json();
        return {
            alive: Boolean(payload?.ok),
            definitive: Boolean(payload?.definitive),
            status: typeof payload?.status === 'number' ? payload.status : undefined,
            contentType: typeof payload?.contentType === 'string' ? payload.contentType : undefined,
        };
    } catch {
        return { alive: false, definitive: false };
    } finally {
        if (timeoutId !== null) {
            window.clearTimeout(timeoutId);
        }
    }
};
