const IMGBB_UPLOAD_URL = "https://api.imgbb.com/1/upload";
const IMGBB_API_KEY = "3fcc8e95dc5395ae49bfedcb59302ca1";
const IMGBB_EXPIRATION_SECONDS = 3600;

const SUPPORTED_CANVAS_AUDIO_EXTENSION = /\.(mp3|wav|mp4|flac|m4a|aac|ogg)$/i;

export const isSupportedCanvasAudioFile = (file: File): boolean => {
    if (SUPPORTED_CANVAS_AUDIO_EXTENSION.test(file.name)) return true;
    const mime = String(file.type || "").toLowerCase();
    return mime.startsWith("audio/") || mime === "video/mp4";
};

export type CanvasMediaFileKind = "image" | "video" | "audio";

export const getCanvasMediaFileKind = (file: File): CanvasMediaFileKind | null => {
    const mime = String(file.type || "").toLowerCase();
    const name = String(file.name || "").toLowerCase();
    if (mime.startsWith("image/") || /\.(png|jpe?g|webp|gif|bmp|avif)$/i.test(name)) return "image";
    if (mime.startsWith("audio/")) return "audio";
    if (mime.startsWith("video/")) return "video";
    if (/\.(mp3|wav|flac|m4a|aac|ogg)$/i.test(name)) return "audio";
    if (/\.(mp4|webm|mov|mkv|avi)$/i.test(name)) return "video";
    return null;
};

const dataUrlToBase64 = (dataUrl: string): string => {
    const parts = dataUrl.split(",");
    if (parts.length < 2 || !parts[1]) {
        throw new Error("Invalid data URL image");
    }
    return parts[1];
};

const blobToBase64 = (blob: Blob): Promise<string> =>
    new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onloadend = () => {
            const result = reader.result;
            if (typeof result !== "string") {
                reject(new Error("Failed to read blob image"));
                return;
            }
            try {
                resolve(dataUrlToBase64(result));
            } catch (error) {
                reject(error);
            }
        };
        reader.onerror = () => reject(new Error("Failed to read blob image"));
        reader.readAsDataURL(blob);
    });

const isLikelyPrivateOrLocalHttpUrl = (value: string): boolean => {
    try {
        const url = new URL(value);
        const host = (url.hostname || "").toLowerCase();
        if (!host) return true;
        if (host === "localhost" || host === "127.0.0.1" || host === "0.0.0.0" || host.endsWith(".local")) return true;
        if (/^10\./.test(host)) return true;
        if (/^192\.168\./.test(host)) return true;
        if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(host)) return true;
        return false;
    } catch (_err) {
        return true;
    }
};

const toImgbbImageParamFromSource = async (source: string): Promise<string> => {
    const input = String(source || "").trim();
    if (!input) throw new Error("Empty image source");

    if (input.startsWith("data:image/")) {
        return dataUrlToBase64(input);
    }

    if (input.startsWith("blob:")) {
        const res = await fetch(input);
        if (!res.ok) {
            throw new Error(`Failed to resolve local blob image (${res.status})`);
        }
        const blob = await res.blob();
        return blobToBase64(blob);
    }

    if (/^https?:\/\//i.test(input) && !isLikelyPrivateOrLocalHttpUrl(input)) {
        // ImgBB can fetch public URL directly.
        return input;
    }

    if (/^https?:\/\//i.test(input)) {
        const res = await fetch(input);
        if (!res.ok) {
            throw new Error(`Failed to fetch image source (${res.status})`);
        }
        const blob = await res.blob();
        return blobToBase64(blob);
    }

    throw new Error("Unsupported image source format");
};

export const uploadImageSourceToImgbb = async (source: string): Promise<string> => {
    const imageParam = await toImgbbImageParamFromSource(source);
    const form = new FormData();
    form.append("key", IMGBB_API_KEY);
    form.append("image", imageParam);
    form.append("expiration", String(IMGBB_EXPIRATION_SECONDS));

    const res = await fetch(IMGBB_UPLOAD_URL, { method: "POST", body: form });
    const rawText = await res.text();
    if (!res.ok) {
        throw new Error(`Image bed upload failed (${res.status}): ${rawText.slice(0, 300)}`);
    }

    let json: any = {};
    try {
        json = rawText ? JSON.parse(rawText) : {};
    } catch (_err) {
        throw new Error("Image bed upload returned invalid JSON");
    }

    if (!json?.success || !json?.data?.url) {
        const msg = json?.error?.message || json?.status_txt || "Unknown upload error";
        throw new Error(`Image bed upload failed: ${msg}`);
    }

    return json.data.url as string;
};
