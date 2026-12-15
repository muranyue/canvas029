const MAX_DISPLAY_IMAGE_SIDE = 720;

export const formatErrorMessage = (error: unknown): string => {
    if (error instanceof Error && error.message) {
        return error.message;
    }

    if (typeof error === 'string' && error.trim()) {
        return error;
    }

    if (error && typeof error === 'object') {
        const e = error as any;
        const type = e.type || e.error?.type || e.name;
        const code = e.code || e.error?.code || e.status;
        const message = e.message || e.error?.message || e.fail_reason || e.detail || e.msg;

        const parts: string[] = [];
        if (type) parts.push(`[${type}]`);
        if (code) parts.push(`(${code})`);
        if (message) parts.push(String(message));

        if (parts.length > 0) {
            return parts.join(' ');
        }

        try {
            return JSON.stringify(error);
        } catch (_err) {
            // no-op
        }
    }

    return 'Unknown error';
};

export const mergeArtifacts = (
    newResults: string[],
    existingArtifacts: string[],
    currentPrimary?: string
): string[] => {
    const merged: string[] = [];
    const seen = new Set<string>();
    const append = (value?: string) => {
        if (!value || seen.has(value)) return;
        seen.add(value);
        merged.push(value);
    };

    newResults.forEach(append);
    append(currentPrimary);
    existingArtifacts.forEach(append);

    return merged;
};

export const createDisplayImageSrc = async (
    source: string,
    maxSide: number = MAX_DISPLAY_IMAGE_SIDE
): Promise<string> => {
    if (!source) return source;

    return new Promise((resolve) => {
        const img = new Image();

        if (/^https?:\/\//i.test(source)) {
            img.crossOrigin = 'anonymous';
        }

        img.onload = () => {
            const naturalWidth = img.naturalWidth || img.width || 0;
            const naturalHeight = img.naturalHeight || img.height || 0;

            if (naturalWidth <= 0 || naturalHeight <= 0) {
                resolve(source);
                return;
            }

            const longestSide = Math.max(naturalWidth, naturalHeight);
            if (longestSide <= maxSide) {
                resolve(source);
                return;
            }

            const scale = maxSide / longestSide;
            const width = Math.max(1, Math.round(naturalWidth * scale));
            const height = Math.max(1, Math.round(naturalHeight * scale));

            const canvas = document.createElement('canvas');
            canvas.width = width;
            canvas.height = height;

            const ctx = canvas.getContext('2d');
            if (!ctx) {
                resolve(source);
                return;
            }

            ctx.imageSmoothingEnabled = true;
            ctx.imageSmoothingQuality = 'high';
            ctx.drawImage(img, 0, 0, width, height);

            try {
                let preview = canvas.toDataURL('image/webp', 0.82);
                if (!preview || preview === 'data:,') {
                    preview = canvas.toDataURL('image/jpeg', 0.85);
                }
                if (!preview || preview === 'data:,') {
                    preview = canvas.toDataURL('image/png');
                }
                resolve(preview && preview !== 'data:,' ? preview : source);
            } catch (_err) {
                resolve(source);
            }
        };

        img.onerror = () => resolve(source);
        img.src = source;
    });
};
