type LocalLogPayload = Record<string, unknown>;

const isLocalHost = (): boolean => {
    if (typeof window === 'undefined') return false;
    return window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';
};

const safeSerialize = (value: unknown): unknown => {
    if (value instanceof Error) {
        const errorLike = value as any;
        const base = {
            name: value.name,
            message: value.message,
            stack: value.stack,
            code: errorLike.code,
            status: errorLike.status,
        } as Record<string, unknown>;

        const extraKeys = [
            'url',
            'method',
            'responseContentType',
            'responseTextSnippet',
            'payload',
            'details',
        ];

        for (const key of extraKeys) {
            if (errorLike[key] !== undefined) {
                base[key] = safeSerialize(errorLike[key]);
            }
        }

        return {
            ...base,
        };
    }

    if (!value || typeof value !== 'object') {
        return value;
    }

    try {
        return JSON.parse(JSON.stringify(value));
    } catch (_err) {
        return String(value);
    }
};

export const reportLocalDevFailure = (payload: LocalLogPayload) => {
    if (!import.meta.env.DEV || !isLocalHost()) return;

    const data = {
        ...payload,
        timestamp: new Date().toISOString(),
    };

    void fetch('/__local_test_log', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
        keepalive: true,
    }).catch(() => {
        // Ignore local logging transport failures.
    });
};

export const normalizeErrorForLocalLog = (error: unknown) => safeSerialize(error);
