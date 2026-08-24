
import { ModelConfig } from "../types";
import { fetchThirdParty, constructUrl } from "../network";
import { uploadImageSourceToImgbb } from "./sd2Assets";

const MINMAX_H3_TEXT_ENDPOINT = '/api/v1/comfyui/comfyui_workflow/minimax_h3_lightx2v_no_pic';
const MINMAX_H3_START_END_ENDPOINT = '/api/v1/comfyui/comfyui_workflow/minimax_h3_lightx2v';
const MINMAX_H3_MULTI_ENDPOINT = '/api/v1/comfyui/comfyui_workflow/minimax_h3_image_audio_to_video_v2_15s';
const MINMAX_H3_QUERY_ENDPOINT = '/api/v1/comfyui/comfyui_workflow/result/{task_id}';
const MINMAX_H3_POLL_INTERVAL_MS = 3000;
const MINMAX_H3_MAX_POLL_ATTEMPTS = 300;

type MinmaxH3MediaInput = { src: string; isVideo?: boolean; isAudio?: boolean };

const normalizeAutodlToken = (key: string): string => String(key || '').trim().replace(/^Bearer\s+/i, '');

const isAutodlSuccessCode = (code: unknown): boolean => {
    if (code === undefined || code === null || code === '') return true;
    if (code === 0 || code === 200) return true;
    const normalized = String(code).trim().toLowerCase();
    return normalized === '0' || normalized === '200' || normalized === 'success' || normalized === 'ok';
};

const getAutodlErrorMessage = (payload: any, fallback = 'Unknown error'): string => {
    const errorMessages = Array.isArray(payload?.errorMessages)
        ? payload.errorMessages.filter(Boolean).join('; ')
        : payload?.errorMessages;
    return String(payload?.msg || payload?.message || payload?.error || errorMessages || fallback);
};

const fetchAutodlJson = async (
    url: string,
    method: 'GET' | 'POST',
    config: ModelConfig,
    body?: any,
    timeout = 120000
): Promise<any> => {
    const token = normalizeAutodlToken(config.key);
    if (!token) throw new Error('API Key missing. Please configure the AutoDL token in settings.');

    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), timeout);
    try {
        const response = await fetch(url, {
            method,
            headers: {
                Authorization: token,
                'Content-Type': 'application/json',
            },
            body: body === undefined ? undefined : JSON.stringify(body),
            signal: controller.signal,
            credentials: 'omit',
        });
        const rawText = await response.text();
        let payload: any = {};
        try {
            payload = rawText ? JSON.parse(rawText) : {};
        } catch (_error) {
            throw new Error(`Minmax H3 returned invalid JSON: ${rawText.slice(0, 300)}`);
        }

        if (!response.ok) {
            const message = getAutodlErrorMessage(payload, rawText);
            throw new Error(`Minmax H3 API Error ${response.status}: ${String(message).slice(0, 300)}`);
        }
        if (!isAutodlSuccessCode(payload?.code)) {
            throw new Error(`Minmax H3 API Error ${payload.code}: ${getAutodlErrorMessage(payload)}`);
        }
        return payload;
    } catch (error: any) {
        if (error?.name === 'AbortError') {
            throw new Error(`Minmax H3 request timed out after ${Math.round(timeout / 1000)}s`);
        }
        throw error;
    } finally {
        window.clearTimeout(timeoutId);
    }
};

const isAudioOrVideoReference = (input: MinmaxH3MediaInput): boolean => {
    if (input.isAudio) return true;
    if (input.isVideo) return true;
    const src = String(input.src || '').toLowerCase();
    return src.startsWith('data:audio/') || /\.(mp3|wav|mp4|flac|m4a|aac|ogg|webm|mov)(?:[?#]|$)/i.test(src);
};

const isPublicHttpUrl = (src: string): boolean => {
    try {
        const url = new URL(src);
        const host = url.hostname.toLowerCase();
        if (url.protocol !== 'http:' && url.protocol !== 'https:') return false;
        if (host === 'localhost' || host === '127.0.0.1' || host === '0.0.0.0' || host.endsWith('.local')) return false;
        if (/^10\./.test(host) || /^192\.168\./.test(host) || /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)) return false;
        return true;
    } catch (_error) {
        return false;
    }
};

const prepareMinmaxH3Inputs = async (inputs: MinmaxH3MediaInput[]): Promise<{ images: string[]; audios: string[] }> => {
    const images: string[] = [];
    const audios: string[] = [];

    for (const input of inputs || []) {
        const src = String(input?.src || '').trim();
        if (!src) continue;

        if (isAudioOrVideoReference(input)) {
            if (!isPublicHttpUrl(src)) {
                throw new Error('Minmax H3 audio/video references must use a publicly accessible URL.');
            }
            if (audios.length < 3) audios.push(src);
            continue;
        }

        if (images.length >= 9) continue;
        images.push(isPublicHttpUrl(src) ? src : await uploadImageSourceToImgbb(src));
    }

    return { images, audios };
};

const extractMinmaxH3ResultUrls = (payload: any): string[] => {
    const data = payload?.data || payload;
    const results = Array.isArray(data?.results) ? data.results : (data?.results ? [data.results] : []);
    const urls: string[] = [];
    const append = (value: any) => {
        if (typeof value !== 'string') return;
        const normalized = value.trim();
        if (!/^https?:\/\//i.test(normalized) || urls.includes(normalized)) return;
        urls.push(normalized);
    };

    append(data?.video_url);
    append(data?.output_url);
    append(data?.download_url);
    append(data?.url);
    for (const result of results) {
        if (typeof result === 'string') {
            append(result);
            continue;
        }
        append(result?.video_url);
        append(result?.output_url);
        append(result?.download_url);
        append(result?.file_url);
        append(result?.url);
    }

    return urls.sort((a, b) => {
        const aVideo = /\.(mp4|webm|mov)(?:[?#]|$)/i.test(a) ? 1 : 0;
        const bVideo = /\.(mp4|webm|mov)(?:[?#]|$)/i.test(b) ? 1 : 0;
        return bVideo - aVideo;
    });
};

export const generateMinimaxH3Video = async (
    config: ModelConfig,
    prompt: string,
    aspectRatio: string,
    duration: string,
    inputMedia: MinmaxH3MediaInput[],
    isStartEndMode: boolean,
    _isReferenceMode: boolean
): Promise<string> => {
    const normalizedPrompt = String(prompt || '')
        .replace(/@(Image|Video|Audio)(?:\s+)?(\d+)/gi, '$1 $2')
        .trim();
    if (!normalizedPrompt) throw new Error('Minmax H3 prompt is required.');

    const { images, audios } = await prepareMinmaxH3Inputs(inputMedia);
    const durationSeconds = Math.min(15, Math.max(3, parseInt(String(duration || '5'), 10) || 5));
    const resolution = aspectRatio === '9:16' ? '768p竖' : '768p横';
    const useStartEndWorkflow = isStartEndMode && images.length > 0;
    const useMultiWorkflow = !useStartEndWorkflow && (images.length > 0 || audios.length > 0);
    const endpoint = useStartEndWorkflow
        ? MINMAX_H3_START_END_ENDPOINT
        : useMultiWorkflow
            ? MINMAX_H3_MULTI_ENDPOINT
            : (config.endpoint || MINMAX_H3_TEXT_ENDPOINT);

    const payload: Record<string, any> = {
        prompt: normalizedPrompt,
        duration: durationSeconds,
        resolution,
    };

    const selectedImages = useStartEndWorkflow
        ? (images.length > 1 ? [images[0], images[images.length - 1]] : images.slice(0, 1))
        : images.slice(0, 9);
    selectedImages.forEach((url, index) => {
        payload[`ref_image_${index}`] = url;
    });
    if (!useStartEndWorkflow) {
        audios.slice(0, 3).forEach((url, index) => {
            payload[`ref_audio_${index}`] = url;
        });
    }

    const createUrl = constructUrl(config.baseUrl || 'https://autodl.art', endpoint);
    const createResponse = await fetchAutodlJson(createUrl, 'POST', config, payload, 180000);
    const taskId = createResponse?.data?.task_id || createResponse?.task_id || createResponse?.data?.id || createResponse?.id;
    if (!taskId) throw new Error('Minmax H3 create task did not return task_id.');

    const queryTemplate = config.queryEndpoint || MINMAX_H3_QUERY_ENDPOINT;
    const queryPath = queryTemplate
        .replace(/\{task_id\}/g, encodeURIComponent(String(taskId)))
        .replace(/\{id\}/g, encodeURIComponent(String(taskId)));
    const queryUrl = constructUrl(config.baseUrl || 'https://autodl.art', queryPath);

    for (let attempt = 0; attempt < MINMAX_H3_MAX_POLL_ATTEMPTS; attempt++) {
        await new Promise(resolve => window.setTimeout(resolve, MINMAX_H3_POLL_INTERVAL_MS));
        const queryResponse = await fetchAutodlJson(queryUrl, 'GET', config, undefined, 30000);
        const data = queryResponse?.data || queryResponse;
        const status = String(data?.status || queryResponse?.status || '').trim().toUpperCase();

        if (status === 'SUCCESS') {
            const urls = extractMinmaxH3ResultUrls(queryResponse);
            if (urls.length > 0) return urls[0];
            throw new Error('Minmax H3 task succeeded but did not return a video URL in data.results.');
        }
        if (status === 'FAILED' || status === 'FAIL' || status === 'ERROR') {
            const reason = getAutodlErrorMessage(data, getAutodlErrorMessage(queryResponse));
            throw new Error(`Minmax H3 task failed: ${reason}`);
        }
    }

    throw new Error(`Minmax H3 generation timed out after ${Math.round((MINMAX_H3_MAX_POLL_ATTEMPTS * MINMAX_H3_POLL_INTERVAL_MS) / 60000)} minutes.`);
};

const retrieveMinimaxFile = async (fileId: string, taskId: string, config: ModelConfig): Promise<string> => {
    const downloadPath = config.downloadEndpoint || '/v1/files/retrieve';
    const finalPath = `${downloadPath}?file_id=${fileId}&task_id=${taskId}`;
    const url = constructUrl(config.baseUrl, finalPath);
    
    try {
        const response = await fetch(url, {
            method: 'GET',
            headers: { 'Authorization': `Bearer ${config.key}` }
        });
        
        if (!response.ok) throw new Error(`Failed to download file: ${response.status}`);
        
        const contentType = response.headers.get('content-type');
        if (contentType && contentType.includes('application/json')) {
            const data = await response.json();
            const downloadUrl = data.download_url || data.file_url || data.url || data.data?.download_url || data.data?.file_url || data.file?.download_url;
            if (downloadUrl) return downloadUrl;
        }

        if (!contentType || !contentType.includes('application/json')) {
             const blob = await response.blob();
             return URL.createObjectURL(blob);
        }

        throw new Error("Could not retrieve file URL from JSON response");

    } catch (e) {
        console.error("Error retrieving Minimax file", e);
        throw new Error("File retrieval failed");
    }
};

export const generateMinimaxVideo = async (
    config: ModelConfig,
    prompt: string,
    aspectRatio: string,
    inputImages: string[],
    isStartEndMode: boolean,
    promptOptimize?: boolean
): Promise<string> => {
     const targetUrl = constructUrl(config.baseUrl, config.endpoint);
     const payload: any = {
        model: config.modelId,
        prompt: prompt,
        aspect_ratio: aspectRatio,
        prompt_optimizer: !!promptOptimize
     };
     
     if (inputImages.length > 0) {
         payload.first_frame_image = inputImages[0];
         if (isStartEndMode && inputImages.length > 1) {
             payload.last_frame_image = inputImages[inputImages.length - 1];
         }
     }
     
     const res = await fetchThirdParty(targetUrl, 'POST', payload, config, { timeout: 900000, retries: 3 });
     const taskId = res.task_id || res.id || res.data?.task_id || res.data?.id; 
     if (!taskId) throw new Error("No Task ID returned from Minimax");
     
     // Polling
     const qUrl = config.queryEndpoint 
        ? constructUrl(config.baseUrl, config.queryEndpoint)
        : `${targetUrl}/${taskId}`;
        
     let attempts = 0;
     while (attempts < 120) {
        await new Promise(r => setTimeout(r, 5000));
        try {
            const check = await fetchThirdParty(qUrl.includes(taskId) || (config.queryEndpoint && config.queryEndpoint.includes('{id}')) ? qUrl : `${qUrl}?task_id=${taskId}`, 'GET', null, config, { timeout: 10000 });
            
            const rootData = check.data;
            if (rootData && typeof rootData === 'object') {
                const status = (rootData.status || '').toString().toUpperCase();
                if (status === 'SUCCESS' || status === 'OK') {
                    if (rootData.data?.file?.download_url) return rootData.data.file.download_url;
                    const fileId = rootData.data?.file_id || rootData.file_id;
                    if (fileId) return await retrieveMinimaxFile(fileId, taskId, config);
                } else if (status === 'FAIL' || status === 'FAILED') {
                    throw new Error(`Minimax failed: ${rootData.fail_reason || 'Unknown'}`);
                }
            }

            const flatStatus = (check.status || '').toString().toUpperCase();
            if ((flatStatus === 'SUCCESS' || flatStatus === 'OK') && check.file_id) {
                return await retrieveMinimaxFile(check.file_id, taskId, config);
            } else if (flatStatus === 'FAIL' || flatStatus === 'FAILED') {
                throw new Error(`Minimax failed: ${check.base_resp?.status_msg || 'Unknown'}`);
            }
        } catch (e: any) {
             if (attempts > 10 && e.isNonRetryable) throw e;
        }
        attempts++;
     }
     throw new Error("Minimax timeout");
};
