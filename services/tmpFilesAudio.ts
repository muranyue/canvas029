import { isSignedUrlExpiredByQuery, isTemporaryHostedUrl } from './mediaFreshness';

const TMPFILES_UPLOAD_ENDPOINT = 'https://tmpfiles.org/api/v1/upload';
const TMPFILES_EXPIRE_SECONDS = 30 * 60;
const TMPFILES_REUSE_SAFETY_MARGIN_MS = 5 * 60 * 1000;
const TMPFILES_MAX_FILE_BYTES = 100 * 1024 * 1024;

export interface TemporaryAudioUpload {
    url: string;
    shareUrl: string;
    expiresAt: number;
}

const parseJsonResponse = async (response: Response, label: string): Promise<any> => {
    const rawText = await response.text();
    let payload: any;
    try {
        payload = rawText ? JSON.parse(rawText) : {};
    } catch (_error) {
        throw new Error(`${label} returned invalid JSON: ${rawText.slice(0, 240)}`);
    }

    if (!response.ok) {
        const message = payload?.message || payload?.error || payload?.status || rawText;
        throw new Error(`${label} failed (${response.status}): ${String(message).slice(0, 240)}`);
    }
    return payload;
};

const resolveTmpFilesDirectUrl = async (shareUrl: string): Promise<string> => {
    const response = await fetch('/__tmpfiles_resolve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ shareUrl }),
    });
    const payload = await parseJsonResponse(response, 'tmpfiles direct-link resolver');
    const directUrl = String(payload?.url || '').trim();
    if (!/^https:\/\/tmpfiles\.org\/dl\//i.test(directUrl)) {
        throw new Error('tmpfiles direct-link resolver did not return a downloadable file URL.');
    }
    return directUrl;
};

export const isTemporaryAudioUrlUsable = (url?: string, expiresAt?: number): url is string => {
    if (!url || !/^https?:\/\//i.test(url)) return false;
    if (isSignedUrlExpiredByQuery(url)) return false;
    if (isTemporaryHostedUrl(url) && !expiresAt) return false;
    if (!expiresAt) return true;
    return Date.now() < expiresAt - TMPFILES_REUSE_SAFETY_MARGIN_MS;
};

export const uploadAudioToTmpFiles = async (
    fileOrBlob: File | Blob,
    fallbackFileName = 'media.bin'
): Promise<TemporaryAudioUpload> => {
    if (!(fileOrBlob instanceof Blob)) {
        throw new Error('The local media file is unavailable. Please select it again.');
    }
    const file = fileOrBlob instanceof File
        ? fileOrBlob
        : new File([fileOrBlob], fallbackFileName, {
            type: fileOrBlob.type || 'application/octet-stream',
        });
    if (file.size <= 0) throw new Error('The selected media file is empty.');
    if (file.size > TMPFILES_MAX_FILE_BYTES) throw new Error('tmpfiles.org accepts files up to 100 MB.');

    const form = new FormData();
    form.append('file', file, file.name || 'audio-file');
    form.append('expire', String(TMPFILES_EXPIRE_SECONDS));

    const response = await fetch(TMPFILES_UPLOAD_ENDPOINT, {
        method: 'POST',
        body: form,
        credentials: 'omit',
    });
    const payload = await parseJsonResponse(response, 'tmpfiles upload');
    if (String(payload?.status || '').toLowerCase() !== 'success') {
        throw new Error(`tmpfiles upload failed: ${String(payload?.message || payload?.status || 'unknown response')}`);
    }

    const shareUrl = String(payload?.data?.url || '').trim();
    if (!/^https:\/\/tmpfiles\.org\//i.test(shareUrl)) {
        throw new Error('tmpfiles upload did not return a valid share URL.');
    }

    const url = await resolveTmpFilesDirectUrl(shareUrl);
    return {
        url,
        shareUrl,
        expiresAt: Date.now() + TMPFILES_EXPIRE_SECONDS * 1000,
    };
};
