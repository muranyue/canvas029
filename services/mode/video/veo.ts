
import type { PendingGenerationTask } from "../../../types";
import { ModelConfig, ModelDef, type OnTaskCreatedCallback, type PollTaskOptions } from "../types";
import { fetchThirdParty, constructUrl } from "../network";
import { isAbortError, sleepWithAbort, throwIfAborted } from "../taskUtils";

const IMGBB_UPLOAD_URL = 'https://api.imgbb.com/1/upload';
const IMGBB_API_KEY = '3fcc8e95dc5395ae49bfedcb59302ca1';
const IMGBB_EXPIRATION_SECONDS = 3600;

// Helper to clean prompt tags (generic fallback)
const cleanPrompt = (prompt: string): string => {
    return prompt.replace(/@(?:Image|Video|图片|视频)(?:\s+)?(\d+)/gi, 'Image $1');
};

const extractGenericVideoUrl = (check: any): string | null => {
     if (check.url) return check.url;
     if (check.output?.url) return check.output.url;
     if (check.result?.url) return check.result.url;
     if (check.data?.url) return check.data.url;
     if (check.data?.video?.url) return check.data.video.url;
     if (check.video?.url) return check.video.url;
     if (Array.isArray(check.data) && check.data[0]?.url) return check.data[0].url;
     return null;
};

export const pollGenericVideoTask = async (
    config: ModelConfig,
    task: PendingGenerationTask,
    options?: PollTaskOptions
): Promise<string> => {
     const signal = options?.signal;
     const queryUrl = task.queryUrl;
     const pollUrl = queryUrl.includes(task.taskId) || (config.queryEndpoint && config.queryEndpoint.includes('{id}'))
        ? queryUrl
        : `${queryUrl}${queryUrl.includes('?') ? '&' : '?'}task_id=${encodeURIComponent(task.taskId)}`;

     let attempts = 0;
     while (attempts < 120) {
        throwIfAborted(signal);
        await sleepWithAbort(attempts === 0 && options?.immediateFirstPoll ? 400 : 5000, signal);
        try {
            const check = await fetchThirdParty(pollUrl, 'GET', null, config, { timeout: 10000 });
            throwIfAborted(signal);
            const status = (check.status || check.task_status || check.state || '').toString().toUpperCase();
            
            if (['SUCCESS', 'SUCCEEDED', 'COMPLETED', 'OK'].includes(status)) {
                 const found = extractGenericVideoUrl(check);
                 if (found) return found;
            } else if (['FAIL', 'FAILED', 'FAILURE', 'ERROR'].includes(status)) {
                 throw new Error(`Video Gen failed: ${check.fail_reason || check.error || 'Unknown error'}`);
            }
        } catch (e: any) {
            if (isAbortError(e)) throw e;
            if (attempts > 10 && e.isNonRetryable) throw e;
        }
        attempts++;
     }
     throw new Error("Video generation timed out");
};

export const generateGenericVideo = async (
    config: ModelConfig,
    modelDef: ModelDef,
    modelName: string,
    prompt: string,
    aspectRatio: string,
    resolution: string,
    duration: string,
    inputImages: string[],
    isStartEndMode: boolean,
    options?: { onTaskCreated?: OnTaskCreatedCallback; signal?: AbortSignal }
): Promise<string> => {
     const baseUrl = config.baseUrl || '';
     const targetUrl = constructUrl(baseUrl, config.endpoint);
     const processedPrompt = cleanPrompt(prompt);

     const payload: any = {
         model: config.modelId,
         prompt: processedPrompt,
         aspect_ratio: aspectRatio,
         resolution: resolution,
         duration: duration,
     };
     
     if (inputImages.length > 0) {
         if (isStartEndMode) {
              payload.image_url = inputImages[0];
              if (inputImages.length > 1) {
                 payload.last_frame_image = inputImages[inputImages.length - 1];
                 payload.tail_image = inputImages[inputImages.length - 1];
              }
         } else {
              payload.image_url = inputImages[0];
         }
         
         payload.image_urls = inputImages; 

         if (modelDef.type === 'KLING') {
             payload.src_image = inputImages[0];
             if (isStartEndMode && inputImages.length > 1) {
                payload.tail_image = inputImages[inputImages.length - 1]; 
             }
         }
     }

     if (modelName.includes('Veo')) {
          payload.quality = resolution;
          if (duration) payload.seconds = parseInt(duration);
     }

     const res = await fetchThirdParty(targetUrl, 'POST', payload, config, { timeout: 900000, retries: 3 });
     
     if (res.url || res.data?.[0]?.url || res.data?.url) {
         return res.url || res.data?.[0]?.url || res.data?.url;
     }

     const taskId = res.id || res.task_id || res.data?.id || res.data?.task_id;
     if (!taskId) throw new Error("No Task ID returned");
     
     const qUrl = config.queryEndpoint 
        ? constructUrl(baseUrl, config.queryEndpoint)
        : `${targetUrl}/${taskId}`;
     const finalQueryUrl = qUrl.includes(String(taskId)) || (config.queryEndpoint && config.queryEndpoint.includes('{id}'))
        ? qUrl.replace('{id}', encodeURIComponent(String(taskId))).replace('{task_id}', encodeURIComponent(String(taskId)))
        : `${qUrl}?task_id=${encodeURIComponent(String(taskId))}`;

     const pendingTask: PendingGenerationTask = {
        taskId: String(taskId),
        provider: 'generic_video',
        kind: 'VIDEO',
        modelName,
        modelId: config.modelId,
        label: modelName,
        baseUrl,
        queryUrl: finalQueryUrl,
        createdAt: Date.now(),
        maxDurationMs: 120 * 5000,
     };
     options?.onTaskCreated?.(pendingTask);

     return await pollGenericVideoTask(config, pendingTask, { signal: options?.signal });
};

const inferImageExtension = (source: string, mimeType: string = ''): string => {
    const normalizedMime = mimeType.toLowerCase();
    if (normalizedMime.includes('png')) return 'png';
    if (normalizedMime.includes('webp')) return 'webp';
    if (normalizedMime.includes('gif')) return 'gif';
    if (normalizedMime.includes('bmp')) return 'bmp';
    if (normalizedMime.includes('svg')) return 'svg';
    if (normalizedMime.includes('jpeg') || normalizedMime.includes('jpg')) return 'jpg';

    try {
        const rawPath = source.startsWith('http') ? new URL(source).pathname : source;
        const path = rawPath.split('?')[0];
        const match = path.match(/\.([a-zA-Z0-9]+)$/);
        if (match && match[1]) {
            return match[1].toLowerCase();
        }
    } catch (e) {
        // Ignore parse failure and use fallback extension
    }

    return 'jpg';
};

const dataUrlToBase64 = (dataUrl: string): string => {
    const parts = dataUrl.split(',');
    if (parts.length < 2 || !parts[1]) {
        throw new Error('Invalid data URL image');
    }
    return parts[1];
};

const blobToBase64 = (blob: Blob): Promise<string> => {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onloadend = () => {
            const result = reader.result;
            if (typeof result !== 'string') {
                reject(new Error('Failed to read blob image'));
                return;
            }
            try {
                resolve(dataUrlToBase64(result));
            } catch (e) {
                reject(e);
            }
        };
        reader.onerror = () => reject(new Error('Failed to read blob image'));
        reader.readAsDataURL(blob);
    });
};

const isLikelyPrivateOrLocalHttpUrl = (value: string): boolean => {
    try {
        const url = new URL(value);
        const host = (url.hostname || '').toLowerCase();
        if (!host) return true;
        if (host === 'localhost' || host === '127.0.0.1' || host === '0.0.0.0' || host.endsWith('.local')) return true;
        if (/^10\./.test(host)) return true;
        if (/^192\.168\./.test(host)) return true;
        if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(host)) return true;
        return false;
    } catch (_err) {
        return true;
    }
};

const toImgbbImageParam = async (inputImage: string): Promise<string> => {
    if (!inputImage) {
        throw new Error('Empty input image');
    }

    if (inputImage.startsWith('data:image/')) {
        return dataUrlToBase64(inputImage);
    }

    if (inputImage.startsWith('blob:')) {
        const res = await fetch(inputImage);
        if (!res.ok) {
            throw new Error(`Failed to resolve blob image (${res.status})`);
        }
        const blob = await res.blob();
        return blobToBase64(blob);
    }

    if (/^https?:\/\//i.test(inputImage) && !isLikelyPrivateOrLocalHttpUrl(inputImage)) {
        return inputImage;
    }

    if (/^https?:\/\//i.test(inputImage)) {
        const res = await fetch(inputImage);
        if (!res.ok) {
            throw new Error(`Failed to fetch local/private image (${res.status})`);
        }
        const blob = await res.blob();
        return blobToBase64(blob);
    }

    throw new Error('Unsupported input image format');
};

const uploadToImgbb = async (inputImage: string): Promise<string> => {
    const imageParam = await toImgbbImageParam(inputImage);
    const form = new FormData();
    form.append('key', IMGBB_API_KEY);
    form.append('image', imageParam);
    form.append('expiration', String(IMGBB_EXPIRATION_SECONDS));

    const res = await fetch(IMGBB_UPLOAD_URL, {
        method: 'POST',
        body: form,
    });

    const rawText = await res.text();
    if (!res.ok) {
        throw new Error(`ImgBB upload failed (${res.status}): ${rawText.slice(0, 300)}`);
    }

    let json: any;
    try {
        json = rawText ? JSON.parse(rawText) : {};
    } catch (_err) {
        throw new Error('ImgBB upload returned invalid JSON');
    }

    if (!json?.success || !json?.data?.url) {
        const msg = json?.error?.message || json?.status_txt || 'Unknown upload error';
        throw new Error(`ImgBB upload failed: ${msg}`);
    }

    return json.data.url;
};

const resolveVeoInputImages = async (inputImages: string[]): Promise<string[]> => {
    const normalized = Array.isArray(inputImages)
        ? inputImages.map((src) => (typeof src === 'string' ? src.trim() : '')).filter((src) => !!src)
        : [];
    if (normalized.length === 0) return [];

    const resolved = await Promise.all(normalized.map(async (src) => {
        if (/^https?:\/\//i.test(src) && !isLikelyPrivateOrLocalHttpUrl(src)) {
            return src;
        }
        return uploadToImgbb(src);
    }));

    return resolved.filter((src) => !!src && /^https?:\/\//i.test(src));
};

const dataUrlToFile = (dataUrl: string, index: number): File => {
    const [header, base64Data] = dataUrl.split(',');
    if (!header || !base64Data) {
        throw new Error(`Reference image ${index + 1} is not a valid data URL`);
    }

    const mimeMatch = header.match(/data:([^;]+);base64/i);
    const mimeType = mimeMatch?.[1] || 'image/jpeg';
    const binary = atob(base64Data);
    const buffer = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
        buffer[i] = binary.charCodeAt(i);
    }
    const ext = inferImageExtension(`image.${mimeType.split('/')[1] || 'jpg'}`, mimeType);
    return new File([buffer], `input_reference_${index + 1}.${ext}`, { type: mimeType });
};

const toInputReferenceFile = async (source: string, index: number): Promise<File> => {
    if (source.startsWith('data:')) {
        return dataUrlToFile(source, index);
    }

    const response = await fetch(source);
    if (!response.ok) {
        throw new Error(`Reference image ${index + 1} fetch failed (${response.status})`);
    }

    const blob = await response.blob();
    const ext = inferImageExtension(source, blob.type);
    const mimeType = blob.type || (ext === 'jpg' ? 'image/jpeg' : `image/${ext}`);
    return new File([blob], `input_reference_${index + 1}.${ext}`, { type: mimeType });
};

const toVeoVideoSize = (aspectRatio: string): string => {
    const [w, h] = aspectRatio.split(':').map(Number);
    if (!Number.isFinite(w) || !Number.isFinite(h) || h <= 0) {
        return '720x1280';
    }
    return w > h ? '1280x720' : '720x1280';
};

const extractVeoVideoUrl = (data: any): string => {
    const candidates = [
        data?.url,
        data?.video_url,
        data?.output,
        data?.upsample_video_url,
        data?.video?.url,
        data?.data?.url,
        data?.data?.video_url,
        data?.data?.output,
        data?.data?.video?.url,
        data?.result?.url,
        data?.result?.video_url,
        data?.detail?.video_url,
        data?.detail?.upsample_video_url,
        data?.detail?.upsample_video_url
    ];

    for (const candidate of candidates) {
        if (typeof candidate === 'string' && candidate.trim()) {
            return candidate.trim();
        }
    }

    return '';
};

const extractVeoStatus = (data: any): string => {
    const candidates = [
        data?.status,
        data?.state,
        data?.task_status,
        data?.detail?.status,
        data?.detail?.video_generation_status,
        data?.detail?.upsample_status,
        data?.data?.status,
        data?.data?.state,
        data?.data?.task_status
    ];

    for (const candidate of candidates) {
        if (candidate !== undefined && candidate !== null && String(candidate).trim()) {
            return String(candidate).trim().toLowerCase();
        }
    }

    return '';
};

const extractVeoError = (data: any): string => {
    const candidates = [
        data?.fail_reason,
        data?.error?.message,
        typeof data?.error === 'string' ? data.error : '',
        data?.message,
        data?.msg,
        data?.error_message,
        data?.video_generation_error,
        data?.detail?.error_message,
        data?.detail?.video_generation_error,
        data?.data?.fail_reason,
        data?.data?.error?.message,
        typeof data?.data?.error === 'string' ? data.data.error : '',
        data?.data?.message,
        data?.data?.msg
    ];

    for (const candidate of candidates) {
        if (typeof candidate === 'string' && candidate.trim()) {
            return candidate.trim();
        }
    }

    return 'Unknown error';
};

const buildVeoQueryUrl = (config: ModelConfig, targetUrl: string, taskId: string): string => {
    const queryEndpoint = config.queryEndpoint;
    if (!queryEndpoint) {
        return `${targetUrl.replace(/\/$/, '')}/${taskId}`;
    }

    const queryBase = constructUrl(config.baseUrl, queryEndpoint);
    if (/\/v1\/video\/query$/i.test(queryBase)) {
        return `${queryBase}?id=${encodeURIComponent(taskId)}`;
    }
    if (queryBase.includes('{id}')) {
        return queryBase.replace('{id}', taskId);
    }
    if (queryBase.includes('{task_id}')) {
        return queryBase.replace('{task_id}', taskId);
    }
    return `${queryBase.replace(/\/$/, '')}/${taskId}`;
};

export const pollVeo3Task = async (
    config: ModelConfig,
    task: PendingGenerationTask,
    options?: PollTaskOptions
): Promise<string> => {
    const signal = options?.signal;
    const queryUrl = task.queryUrl;
    let attempts = 0;
    while (attempts < 120) {
        throwIfAborted(signal);
        await sleepWithAbort(attempts === 0 && options?.immediateFirstPoll ? 400 : 5000, signal);

        let check: any;
        try {
            check = await fetchThirdParty(queryUrl, 'GET', null, config, {
                timeout: 10000,
                extraHeaders: {
                    'Content-Type': 'application/json',
                    'Accept': 'application/json',
                }
            });
        } catch (e: any) {
            if (isAbortError(e)) throw e;
            if (e?.status === 404) {
                attempts++;
                continue;
            }
            if (attempts > 20 || e.isNonRetryable) throw e;
            attempts++;
            continue;
        }

        throwIfAborted(signal);
        const status = extractVeoStatus(check);
        if (['completed', 'success', 'succeeded', 'ok', 'finish', 'finished', 'media_generation_status_successful'].includes(status)) {
            const videoUrl = extractVeoVideoUrl(check);
            if (videoUrl) return videoUrl;
            throw new Error(`Veo3 completed but no video url found: ${JSON.stringify(check)}`);
        }
        if (['failed', 'failure', 'error', 'cancelled', 'canceled', 'media_generation_status_failed'].includes(status)) {
            throw new Error(`Veo3 failed: ${extractVeoError(check)}`);
        }

        attempts++;
    }
    throw new Error("Veo3 generation timed out");
};

export const generateVeo3Video = async (
    config: ModelConfig,
    prompt: string,
    aspectRatio: string,
    duration: string,
    inputImages: string[],
    watermark: boolean = false,
    isStartEndMode: boolean = false,
    allowLastFrame: boolean = true,
    options?: { onTaskCreated?: OnTaskCreatedCallback; signal?: AbortSignal; modelName?: string }
): Promise<string> => {
    const baseUrl = config.baseUrl || '';
    const targetUrl = constructUrl(baseUrl, config.endpoint || '/v1/video/create');
    const processedPrompt = cleanPrompt(prompt).trim();
    if (!processedPrompt) {
        throw new Error('Prompt is required.');
    }
    const size = toVeoVideoSize(aspectRatio);
    const enableUpsample = size === '1280x720';

    const filteredImages = inputImages.filter(Boolean);
    const imagesToUpload = filteredImages.length > 0
        ? (isStartEndMode && allowLastFrame && filteredImages.length > 1
            ? [filteredImages[0], filteredImages[filteredImages.length - 1]]
            : [filteredImages[0]])
        : [];
    const resolvedImages = await resolveVeoInputImages(imagesToUpload);

    const payload: any = {
        model: config.modelId,
        prompt: processedPrompt,
        aspect_ratio: aspectRatio,
        enhance_prompt: true,
        enable_upsample: enableUpsample,
    };

    if (resolvedImages.length > 0) {
        payload.images = resolvedImages;
    }

    const res = await fetchThirdParty(targetUrl, 'POST', payload, config, {
        timeout: 120000,
        retries: 1,
        extraHeaders: {
            'Accept': 'application/json',
        }
    });
    const directUrl = extractVeoVideoUrl(res);
    if (directUrl) {
        return directUrl;
    }

    const taskId = res.id || res.task_id || res.data?.id || res.data?.task_id;
    if (!taskId) {
        const status = extractVeoStatus(res);
        if (['failed', 'failure', 'error', 'cancelled', 'canceled'].includes(status)) {
            throw new Error(`Veo3 failed: ${extractVeoError(res)}`);
        }
        throw new Error(`No Task ID returned from Veo3: ${JSON.stringify(res)}`);
    }

    const queryUrl = buildVeoQueryUrl(config, targetUrl, taskId);
    const pendingTask: PendingGenerationTask = {
        taskId: String(taskId),
        provider: 'veo3',
        kind: 'VIDEO',
        modelName: options?.modelName || 'Veo 3.1 Fast',
        modelId: config.modelId,
        label: options?.modelName || 'Veo 3',
        baseUrl,
        queryUrl,
        createdAt: Date.now(),
        maxDurationMs: 120 * 5000,
    };
    options?.onTaskCreated?.(pendingTask);

    return await pollVeo3Task(config, pendingTask, { signal: options?.signal });
};

export const pollGrokVideoTask = async (
    config: ModelConfig,
    task: PendingGenerationTask,
    options?: PollTaskOptions
): Promise<string> => {
     const signal = options?.signal;
     const qUrl = task.queryUrl;
     let attempts = 0;
     while (attempts < 120) {
        throwIfAborted(signal);
        await sleepWithAbort(attempts === 0 && options?.immediateFirstPoll ? 400 : 5000, signal);
        try {
            const check = await fetchThirdParty(qUrl, 'GET', null, config, { timeout: 10000 });
            throwIfAborted(signal);
            const status = (check.status || check.data?.status || '').toString().toLowerCase();

            if (['success', 'succeeded', 'completed', 'complete', 'ok'].includes(status)) {
                 if (check.video_url) return check.video_url;
                 if (check.data?.video_url) return check.data.video_url;
                 if (check.url) return check.url;
                 if (check.data?.url) return check.data.url;
                 throw new Error(`Grok completed but no video url found: ${JSON.stringify(check)}`);
            } else if (['failed', 'failure', 'error'].includes(status)) {
                 const errorMessage =
                    check.error?.message ||
                    check.data?.error?.message ||
                    check.fail_reason ||
                    check.data?.fail_reason ||
                    check.error ||
                    'Unknown error';
                 throw new Error(`Grok failed: ${errorMessage}`);
            }
        } catch (e: any) {
            if (isAbortError(e)) throw e;
            if (attempts > 20 && e.isNonRetryable) throw e;
        }
        attempts++;
     }
     throw new Error("Grok generation timed out");
};

export const generateGrokVideo = async (
    config: ModelConfig,
    prompt: string,
    aspectRatio: string,
    grokSize: string,
    duration: string,
    inputImages: string[],
    options?: { onTaskCreated?: OnTaskCreatedCallback; signal?: AbortSignal; modelName?: string }
): Promise<string> => {
     const effectiveBaseUrl = (!config.baseUrl || /localhost:3000/i.test(config.baseUrl) || /api\.openai\.com/i.test(config.baseUrl))
        ? 'https://www.geeknow.top'
        : config.baseUrl;
     const effectiveEndpoint = /^\/v1\/video(\/create)?$/i.test(String(config.endpoint || '').trim())
        ? '/v1/videos'
        : (config.endpoint || '/v1/videos');
     const effectiveQueryEndpoint = (!config.queryEndpoint || /^\/v1\/video\/query$/i.test(String(config.queryEndpoint).trim()))
        ? '/v1/videos/{task_id}'
        : config.queryEndpoint;
     const effectiveConfig = {
        ...config,
        baseUrl: effectiveBaseUrl,
        endpoint: effectiveEndpoint,
        queryEndpoint: effectiveQueryEndpoint,
     };

     const targetUrl = constructUrl(effectiveConfig.baseUrl, effectiveConfig.endpoint);
     const processedPrompt = cleanPrompt(prompt);

     const normalizedSizeInput = String(grokSize || '').trim();
     const normalizedSizeKey = normalizedSizeInput.toLowerCase();
     const sizeValue = normalizedSizeKey === '1080p'
        ? '1080P'
        : normalizedSizeKey === '720p'
            ? '720P'
            : (/^1080P$/i.test(normalizedSizeInput) ? '1080P' : '720P');
     const normalizedDurationInput = String(duration || '').trim().toLowerCase();
     const secondsValue = normalizedDurationInput === '10s' || normalizedDurationInput === '10'
        ? '10'
        : '6';
     // Grok duration is coupled to model id: base = 6s, pro = 10s.
     const modelId = secondsValue === '10' ? 'grok-video-3-pro' : 'grok-video-3';
     const payload = new FormData();
     payload.append('model', modelId);
     payload.append('prompt', processedPrompt);
     if (aspectRatio) payload.append('aspect_ratio', aspectRatio);
     // Grok uses provider-specific size tokens instead of the generic resolution field.
     payload.append('size', sizeValue);
     payload.append('seconds', secondsValue);

     const appendInputReference = async (source: string, index: number) => {
         if (!source) return;
         try {
             const file = await toInputReferenceFile(source, index);
             payload.append('input_reference', file, file.name);
         } catch (e: any) {
             if (/^https?:\/\//i.test(source)) {
                 console.warn(`Fallback to URL input_reference for Grok reference ${index + 1}`, e);
                 payload.append('input_reference', source);
             } else {
                 throw new Error(`Unable to read Grok reference ${index + 1}: ${e?.message || e}`);
             }
         }
     };

     const references = inputImages.filter(Boolean);
     for (let i = 0; i < references.length; i++) {
         await appendInputReference(references[i], i);
     }

     console.info('[Grok video 3] submit payload', {
         model: modelId,
         seconds: secondsValue,
         size: sizeValue,
         aspect_ratio: aspectRatio,
         input_reference_count: references.length,
     });

     const res = await fetchThirdParty(targetUrl, 'POST', payload, effectiveConfig, { timeout: 120000, isFormData: true });

     const taskId = res.id || res.task_id || res.data?.id;
     if (!taskId) throw new Error("No Task ID returned from Grok");

     const queryTemplate = effectiveConfig.queryEndpoint || '/v1/videos/{task_id}';
     const queryEndpoint = queryTemplate
        .replace('{task_id}', encodeURIComponent(taskId))
        .replace('{id}', encodeURIComponent(taskId));
     const qUrl = constructUrl(effectiveConfig.baseUrl, queryEndpoint);

     const pendingTask: PendingGenerationTask = {
        taskId: String(taskId),
        provider: 'grok',
        kind: 'VIDEO',
        modelName: options?.modelName || 'Grok video 3',
        modelId,
        label: 'Grok video 3',
        baseUrl: effectiveBaseUrl,
        queryUrl: qUrl,
        createdAt: Date.now(),
        maxDurationMs: 120 * 5000,
     };
     options?.onTaskCreated?.(pendingTask);

     return await pollGrokVideoTask(effectiveConfig, pendingTask, { signal: options?.signal });
};
