export const createAbortError = (message = 'Task aborted'): Error => {
    const err = new Error(message);
    err.name = 'AbortError';
    return err;
};

export const isAbortError = (error: unknown): boolean => {
    if (!error) return false;
    if (error instanceof DOMException && error.name === 'AbortError') return true;
    if (typeof error === 'object' && (error as any).name === 'AbortError') return true;
    return false;
};

export const throwIfAborted = (signal?: AbortSignal): void => {
    if (signal?.aborted) {
        throw createAbortError('Background polling aborted');
    }
};

export const sleepWithAbort = (ms: number, signal?: AbortSignal): Promise<void> => {
    if (signal?.aborted) {
        return Promise.reject(createAbortError('Background polling aborted'));
    }

    const delayMs = Math.max(0, ms);
    return new Promise((resolve, reject) => {
        const timerId = globalThis.setTimeout(() => {
            if (signal) {
                signal.removeEventListener('abort', onAbort);
            }
            resolve();
        }, delayMs);

        const onAbort = () => {
            globalThis.clearTimeout(timerId);
            if (signal) {
                signal.removeEventListener('abort', onAbort);
            }
            reject(createAbortError('Background polling aborted'));
        };

        if (signal) {
            signal.addEventListener('abort', onAbort, { once: true });
        }
    });
};
