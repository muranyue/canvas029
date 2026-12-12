
import { EnvConfig } from "../env";
import { ModelDef, ModelConfig } from "./types";

export type { ModelConfig };

const CUSTOM_MODELS_KEY = 'CUSTOM_MODEL_REGISTRY';
const loadCustomModels = (): Record<string, ModelDef> => {
    if (typeof window === 'undefined') return {};
    try {
        const stored = localStorage.getItem(CUSTOM_MODELS_KEY);
        return stored ? JSON.parse(stored) : {};
    } catch(e) { return {}; }
};

const customModels = loadCustomModels();

export const MODEL_REGISTRY: Record<string, ModelDef> = {
  // --- Image Models ---
  'BananaPro': { id: 'gemini-3-pro-image-preview', name: 'Banana Pro', type: 'CHAT', category: 'IMAGE', defaultEndpoint: '/v1/chat/completions' },
  'Banana Pro Edit': { 
      id: 'gemini-3-pro-image-preview', 
      name: 'Banana Pro Edit', 
      type: 'BANANA_EDIT_ASYNC', 
      category: 'IMAGE', 
      defaultBaseUrl: 'https://duomiapi.com',
      defaultEndpoint: 'https://duomiapi.com/api/gemini/nano-banana',
      defaultQueryEndpoint: 'https://duomiapi.com/api/gemini/nano-banana/{task_id}'
  },
  'Banana 2': {
      id: 'gemini-3.1-flash-image-preview',
      name: 'Banana 2',
      type: 'BANANA_EDIT_ASYNC',
      category: 'IMAGE',
      defaultBaseUrl: 'https://duomiapi.com',
      defaultEndpoint: 'https://duomiapi.com/api/gemini/nano-banana',
      defaultQueryEndpoint: 'https://duomiapi.com/api/gemini/nano-banana/{task_id}'
  },
  'Banana': { id: 'gemini-2.5-flash-image-preview', name: 'Banana', type: 'CHAT', category: 'IMAGE', defaultEndpoint: '/v1/chat/completions' },
  'Flux2': { id: 'flux-kontext-pro', name: 'Flux 2', type: 'IMAGE_GEN', category: 'IMAGE', defaultEndpoint: '/v1/images/generations' },
  
  'Jmeng 4.5': { id: 'doubao-seedream-4-5-251128', name: 'Jmeng 4.5', type: 'IMAGE_GEN', category: 'IMAGE', defaultEndpoint: '/v1/images/generations' },
  'Jmeng 4': { id: 'doubao-seedream-4-0-250828', name: 'Jmeng 4', type: 'IMAGE_GEN', category: 'IMAGE', defaultEndpoint: '/v1/images/generations' },
  'Seedream 5.5': {
      id: 'YB-Seedream-5.5',
      name: 'Seedream 5.5',
      type: 'IMAGE_GEN',
      category: 'IMAGE',
      defaultBaseUrl: 'https://maxforai.top',
      defaultEndpoint: '/v1/images/generations'
  },
  
  'Midjourney': { id: 'mj_modal', name: 'Midjourney', type: 'MJ_MODAL', category: 'IMAGE', defaultEndpoint: '/mj/submit/modal' },
  'GPT Image 2': {
      id: 'gpt-image-2',
      name: 'GPT Image 2',
      type: 'IMAGE_GEN',
      category: 'IMAGE',
      defaultEndpoint: 'https://duomiapi.com/v1/images/generations?async=true',
      defaultQueryEndpoint: '/v1/tasks/{id}'
  },
  'GPT Image 2.5 Flare': {
      id: 'gpt-image-2.5-flare',
      name: 'GPT Image 2.5 Flare',
      type: 'IMAGE_GEN',
      category: 'IMAGE',
      defaultEndpoint: 'https://duomiapi.com/v1/images/generations?async=true',
      defaultQueryEndpoint: '/v1/tasks/{id}'
  },
  'GPT Image 2.5 Sunburst': {
      id: 'gpt-image-2.5-sunburst',
      name: 'GPT Image 2.5 Sunburst',
      type: 'IMAGE_GEN',
      category: 'IMAGE',
      defaultEndpoint: 'https://duomiapi.com/v1/images/generations?async=true',
      defaultQueryEndpoint: '/v1/tasks/{id}'
  },
  'GPT Image 2.6 Flare': {
      id: 'gpt-image-2.6-flare',
      name: 'GPT Image 2.6 Flare',
      type: 'IMAGE_GEN',
      category: 'IMAGE',
      defaultEndpoint: 'https://duomiapi.com/v1/images/generations?async=true',
      defaultQueryEndpoint: '/v1/tasks/{id}'
  },
  'GPT Image 2.6 Sunburst': {
      id: 'gpt-image-2.6-sunburst',
      name: 'GPT Image 2.6 Sunburst',
      type: 'IMAGE_GEN',
      category: 'IMAGE',
      defaultEndpoint: 'https://duomiapi.com/v1/images/generations?async=true',
      defaultQueryEndpoint: '/v1/tasks/{id}'
  },
  'Zimage': { id: 'z-image-turbo', name: 'Qwen Zimage', type: 'IMAGE_GEN', category: 'IMAGE', defaultEndpoint: '/v1/images/generations' },
  'Qwenedit': { id: 'qwen-image-edit-2509', name: 'Qwen Edit', type: 'IMAGE_GEN', category: 'IMAGE', defaultEndpoint: '/v1/images/generations' },

  // --- Video Models ---
  'Veo 3.1 Fast': { id: 'veo3.1', name: 'Veo 3.1 Fast', type: 'VIDEO_GEN_STD', category: 'VIDEO', defaultEndpoint: '/v1/video/create', defaultQueryEndpoint: '/v1/video/query' },
  'Veo 3.1 Pro': { id: 'veo3.1-pro', name: 'Veo 3.1 Pro', type: 'VIDEO_GEN_STD', category: 'VIDEO', defaultEndpoint: '/v1/video/create', defaultQueryEndpoint: '/v1/video/query' },
  'omni-flash': { id: 'omni-flash', name: 'omni-flash', type: 'VIDEO_GEN_STD', category: 'VIDEO', defaultEndpoint: '/v1/video/create', defaultQueryEndpoint: '/v1/video/query' },
  'Hailuo 2.0': { 
      id: 'MiniMax-Hailuo-02', 
      name: 'Hailuo 2.0', 
      type: 'VIDEO_GEN_MINIMAX', 
      category: 'VIDEO', 
      defaultEndpoint: '/v1/video_generation',
      defaultQueryEndpoint: '/v1/query/video_generation',
      defaultDownloadEndpoint: '/v1/files/retrieve'
  },
  'Hailuo 2.3': { 
      id: 'MiniMax-Hailuo-2.3', 
      name: 'Hailuo 2.3', 
      type: 'VIDEO_GEN_MINIMAX', 
      category: 'VIDEO', 
      defaultEndpoint: '/v1/video_generation',
      defaultQueryEndpoint: '/v1/query/video_generation',
      defaultDownloadEndpoint: '/v1/files/retrieve'
  },
  'Minmax H3': {
      id: 'minimax-h3',
      name: 'Minmax H3',
      type: 'VIDEO_GEN_MINIMAX',
      category: 'VIDEO',
      defaultBaseUrl: 'https://www.autodl.art',
      defaultEndpoint: '/api/v1/comfyui/comfyui_workflow/minimax_h3_zm_u24',
      defaultQueryEndpoint: '/api/v1/comfyui/comfyui_workflow/result/{task_id}'
  },
  
  // Kling O1 Split
  'Kling O1 Std': { id: 'kling-omni-video', name: 'Kling O1 Std', type: 'KLING_OMNI', category: 'VIDEO', defaultEndpoint: '/kling/v1/videos/omni-video' },
  'Kling O1 Pro': { id: 'kling-omni-video', name: 'Kling O1 Pro', type: 'KLING_OMNI', category: 'VIDEO', defaultEndpoint: '/kling/v1/videos/omni-video' },
  
  'Jmeng 3.5': { id: 'doubao-seedance-1-5-pro', name: 'Jmeng 3.5', type: 'VIDEO_GEN_STD', category: 'VIDEO', defaultEndpoint: '/v1/videos' },
  
  // Kling 2.6
  'Kling 2.6 ProNS': { id: 'kling-v2-6', name: 'Kling 2.6 ProNS', type: 'KLING', category: 'VIDEO', defaultEndpoint: '/kling/v1/videos' },
  'Kling 2.6 ProYS': { id: 'kling-v2-6', name: 'Kling 2.6 ProYS', type: 'KLING', category: 'VIDEO', defaultEndpoint: '/kling/v1/videos' },
  
  // Kling 2.5
  'Kling 2.5 Std': { id: 'kling-v2-5-turbo', name: 'Kling 2.5 Std', type: 'KLING', category: 'VIDEO', defaultEndpoint: '/kling/v1/videos' },
  'Kling 2.5 Pro': { id: 'kling-v2-5-turbo', name: 'Kling 2.5 Pro', type: 'KLING', category: 'VIDEO', defaultEndpoint: '/kling/v1/videos' },

  'Wan2.6': { 
      id: 'wan2.6-i2v', 
      name: 'Qwen Wan 2.6', 
      type: 'VIDEO_GEN_STD', 
      category: 'VIDEO', 
      defaultEndpoint: '/alibailian/api/v1/services/aigc/video-generation/video-synthesis',
      defaultQueryEndpoint: '/alibailian/api/v1/tasks/{id}'
  },
  'Wan2.5': { 
      id: 'wan2.5-i2v-preview', 
      name: 'Qwen Wan 2.5', 
      type: 'VIDEO_GEN_STD', 
      category: 'VIDEO', 
      defaultEndpoint: '/alibailian/api/v1/services/aigc/video-generation/video-synthesis',
      defaultQueryEndpoint: '/alibailian/api/v1/tasks/{id}'
  },
  'HappyWan': {
      id: 'HJ-Happywan',
      name: 'HappyWan',
      type: 'VIDEO_GEN_STD',
      category: 'VIDEO',
      defaultBaseUrl: 'https://maxforai.top',
      defaultEndpoint: '/v1/videos',
      defaultQueryEndpoint: '/v1/videos/{task_id}',
      defaultDownloadEndpoint: '/v1/v/{task_id}'
  },
  'HappyWan Prime': {
      id: 'DM-Happywan-prime',
      name: 'HappyWan Prime',
      type: 'VIDEO_GEN_STD',
      category: 'VIDEO',
      defaultBaseUrl: 'https://maxforai.top',
      defaultEndpoint: '/v1/videos',
      defaultQueryEndpoint: '/v1/videos/{task_id}',
      defaultDownloadEndpoint: '/v1/v/{task_id}'
  },
  
  'Grok video 3': {
      id: 'grok-video-3',
      name: 'Grok Video',
      type: 'VIDEO_GEN_STD',
      category: 'VIDEO',
      defaultBaseUrl: 'https://www.geeknow.top',
      defaultEndpoint: '/v1/videos',
      defaultQueryEndpoint: '/v1/videos/{task_id}'
  },
  
  'Vidu Q2 Pro': { 
      id: 'q2-pro', 
      name: 'Vidu Q2 Pro', 
      type: 'VIDEO_GEN_VIDU', 
      category: 'VIDEO', 
      defaultEndpoint: '/tencent-vod/v1/aigc-video', 
      defaultQueryEndpoint: '/tencent-vod/v1/query/{task_id}' 
  },
  'Vidu Q2 Turbo': { 
      id: 'q2-turbo', 
      name: 'Vidu Q2 Turbo', 
      type: 'VIDEO_GEN_VIDU', 
      category: 'VIDEO', 
      defaultEndpoint: '/tencent-vod/v1/aigc-video', 
      defaultQueryEndpoint: '/tencent-vod/v1/query/{task_id}' 
  },
  'Vidu Q3': {
      id: 'viduq3',
      name: 'Vidu Q3',
      type: 'VIDEO_GEN_VIDU',
      category: 'VIDEO',
      defaultEndpoint: '/ent/v2/text2video',
      defaultQueryEndpoint: '/ent/v2/tasks/{id}/creations'
  },
  'Vidu Q3 Pro': {
      id: 'viduq3-pro',
      name: 'Vidu Q3 Pro',
      type: 'VIDEO_GEN_VIDU',
      category: 'VIDEO',
      defaultEndpoint: '/ent/v2/text2video',
      defaultQueryEndpoint: '/ent/v2/tasks/{id}/creations'
  },
  'Vidu Q3 Turbo': {
      id: 'viduq3-turbo',
      name: 'Vidu Q3 Turbo',
      type: 'VIDEO_GEN_VIDU',
      category: 'VIDEO',
      defaultEndpoint: '/ent/v2/text2video',
      defaultQueryEndpoint: '/ent/v2/tasks/{id}/creations'
  },
  'SD 2.0 Fast': {
      id: 'HJ-seedance-2.0-fast',
      name: 'SD 2.0 Fast',
      type: 'VIDEO_GEN_STD',
      category: 'VIDEO',
      defaultBaseUrl: 'https://maxforai.top',
      defaultEndpoint: '/v1/videos',
      defaultQueryEndpoint: '/v1/videos/{task_id}',
      defaultDownloadEndpoint: '/v1/v/{task_id}'
  },
  'SD 2.0': {
      id: 'MF-seedance-2.0',
      name: 'SD 2.0',
      type: 'VIDEO_GEN_STD',
      category: 'VIDEO',
      defaultBaseUrl: 'https://maxforai.top',
      defaultEndpoint: '/v1/videos',
      defaultQueryEndpoint: '/v1/videos/{task_id}',
      defaultDownloadEndpoint: '/v1/v/{task_id}'
  },
  'SD 2.5': {
      id: '特惠HJ-seedance2.5-',
      name: 'SD 2.5',
      type: 'VIDEO_GEN_STD',
      category: 'VIDEO',
      defaultBaseUrl: 'https://maxforai.top',
      defaultEndpoint: '/v1/videos',
      defaultQueryEndpoint: '/v1/videos/{task_id}',
      defaultDownloadEndpoint: '/v1/v/{task_id}'
  },
  'SD 2.5 Fast': {
      id: '官转sd2.5Flash-条',
      name: 'SD 2.5 Fast',
      type: 'VIDEO_GEN_STD',
      category: 'VIDEO',
      defaultBaseUrl: 'https://maxforai.top',
      defaultEndpoint: '/v1/videos',
      defaultQueryEndpoint: '/v1/videos/{task_id}',
      defaultDownloadEndpoint: '/v1/v/{task_id}'
  },
  
  ...customModels
};

const getStorageKey = (modelName: string) => `API_CONFIG_MODEL_${modelName}`;

const normalizeStoredModelConfig = (modelName: string, parsed: any, def: ModelDef): ModelConfig => {
    const baseConfig: ModelConfig = {
        baseUrl: parsed?.baseUrl || def.defaultBaseUrl || EnvConfig.DEFAULT_BASE_URL,
        key: parsed?.key || '',
        modelId: parsed?.modelId || def.id,
        endpoint: parsed?.endpoint || def.defaultEndpoint,
        queryEndpoint: parsed?.queryEndpoint || def.defaultQueryEndpoint || '',
        downloadEndpoint: parsed?.downloadEndpoint || def.defaultDownloadEndpoint || '',
        ...(typeof parsed?.fallbackEnabled === 'boolean' ? { fallbackEnabled: parsed.fallbackEnabled } : {})
    };

    const isBananaEditModel = modelName === 'Banana Pro Edit' || modelName === 'Banana 2';
    if (isBananaEditModel) {
        const normalizedBaseUrl = String(baseConfig.baseUrl || '').trim();
        const normalizedEndpoint = String(baseConfig.endpoint || '').trim();
        const normalizedQueryEndpoint = String(baseConfig.queryEndpoint || '').trim();
        const hasLegacyBaseUrl =
            !normalizedBaseUrl ||
            normalizedBaseUrl === EnvConfig.DEFAULT_BASE_URL ||
            /localhost:3000/i.test(normalizedBaseUrl) ||
            /api\.openai\.com/i.test(normalizedBaseUrl);
        const hasLegacyEndpoint =
            !normalizedEndpoint ||
            /^\/api\/gemini\/nano-banana(?:-edit)?$/i.test(normalizedEndpoint);
        const hasLegacyQuery =
            !normalizedQueryEndpoint ||
            /^\/api\/gemini\/nano-banana\/\{(?:task_id|id)\}$/i.test(normalizedQueryEndpoint);

        return {
            ...baseConfig,
            baseUrl: hasLegacyBaseUrl ? (def.defaultBaseUrl || baseConfig.baseUrl) : baseConfig.baseUrl,
            endpoint: hasLegacyEndpoint ? def.defaultEndpoint : baseConfig.endpoint,
            queryEndpoint: hasLegacyQuery ? (def.defaultQueryEndpoint || baseConfig.queryEndpoint) : baseConfig.queryEndpoint,
        };
    }

    const isVeoModel = modelName === 'Veo 3.1 Fast' || modelName === 'Veo 3.1 Pro' || modelName === 'omni-flash';
    if (isVeoModel) {
        const normalizedBaseUrl = String(baseConfig.baseUrl || '').trim();
        const normalizedEndpoint = String(baseConfig.endpoint || '').trim();
        const normalizedQueryEndpoint = String(baseConfig.queryEndpoint || '').trim();
        const normalizedModelId = String(baseConfig.modelId || '').trim();

        const hasLegacyBaseUrl =
            !normalizedBaseUrl ||
            normalizedBaseUrl === EnvConfig.DEFAULT_BASE_URL ||
            /localhost:3000/i.test(normalizedBaseUrl) ||
            /api\.openai\.com/i.test(normalizedBaseUrl);
        const hasLegacyEndpoint =
            !normalizedEndpoint ||
            /^\/v1\/videos$/i.test(normalizedEndpoint) ||
            /^\/v1\/video\/create$/i.test(normalizedEndpoint) === false;
        const hasLegacyQuery =
            !normalizedQueryEndpoint ||
            /^\/v1\/videos\/\{id\}$/i.test(normalizedQueryEndpoint) ||
            /^\/v1\/videos\/\{task_id\}$/i.test(normalizedQueryEndpoint);
        const hasLegacyModelId =
            !normalizedModelId ||
            /^veo_3_1(?:-fast)?(?:-4K|-components|-components-4K)?$/i.test(normalizedModelId) ||
            /^veo_3_1-pro(?:-4K|-components|-components-4K)?$/i.test(normalizedModelId);

        return {
            ...baseConfig,
            baseUrl: hasLegacyBaseUrl ? (def.defaultBaseUrl || baseConfig.baseUrl) : baseConfig.baseUrl,
            modelId: hasLegacyModelId ? def.id : baseConfig.modelId,
            endpoint: hasLegacyEndpoint ? def.defaultEndpoint : baseConfig.endpoint,
            queryEndpoint: hasLegacyQuery ? (def.defaultQueryEndpoint || baseConfig.queryEndpoint) : baseConfig.queryEndpoint,
        };
    }

    const isMinmaxH3 = modelName === 'Minmax H3';
    if (isMinmaxH3) {
        const normalizedBaseUrl = String(baseConfig.baseUrl || '').trim();
        const normalizedEndpoint = String(baseConfig.endpoint || '').trim();
        const hasLegacyBaseUrl = /^https?:\/\/autodl\.art\/?$/i.test(normalizedBaseUrl);
        const hasLegacyEndpoint = /(?:^|\/)api\/v1\/comfyui\/comfyui_workflow\/minimax_h3_lightx2v_no_pic\/?$/i.test(normalizedEndpoint);

        return {
            ...baseConfig,
            baseUrl: hasLegacyBaseUrl ? (def.defaultBaseUrl || baseConfig.baseUrl) : baseConfig.baseUrl,
            endpoint: hasLegacyEndpoint ? def.defaultEndpoint : baseConfig.endpoint,
        };
    }

    if (modelName === 'SD 2.0' || modelName === 'SD 2.0 Fast') {
        const normalizedBaseUrl = String(baseConfig.baseUrl || '').trim();
        const normalizedEndpoint = String(baseConfig.endpoint || '').trim();
        const normalizedQueryEndpoint = String(baseConfig.queryEndpoint || '').trim();
        const normalizedModelId = String(baseConfig.modelId || '').trim();

        const hasLegacyBaseUrl = !normalizedBaseUrl || /ai\.t8star\.cn/i.test(normalizedBaseUrl);
        const hasLegacyEndpoint = !normalizedEndpoint || /^\/seedance\/v3\//i.test(normalizedEndpoint);
        const hasLegacyQuery = !normalizedQueryEndpoint || /^\/seedance\/v3\//i.test(normalizedQueryEndpoint);
        const hasLegacyModelId = !normalizedModelId || /^doubao-seedance-2-0(?:-fast)?-260128$/i.test(normalizedModelId);

        return {
            ...baseConfig,
            baseUrl: hasLegacyBaseUrl ? (def.defaultBaseUrl || baseConfig.baseUrl) : baseConfig.baseUrl,
            modelId: hasLegacyModelId ? def.id : baseConfig.modelId,
            endpoint: hasLegacyEndpoint ? def.defaultEndpoint : baseConfig.endpoint,
            queryEndpoint: hasLegacyQuery ? (def.defaultQueryEndpoint || baseConfig.queryEndpoint) : baseConfig.queryEndpoint,
            downloadEndpoint: baseConfig.downloadEndpoint || def.defaultDownloadEndpoint || '',
        };
    }

    if (modelName === 'HappyWan') {
        const normalizedModelId = String(baseConfig.modelId || '').trim();
        if (normalizedModelId === 'DM-Happywan-prime') {
            if (typeof window !== 'undefined' && baseConfig.key && !localStorage.getItem(getStorageKey('HappyWan Prime'))) {
                localStorage.setItem(
                    getStorageKey('HappyWan Prime'),
                    JSON.stringify({ ...baseConfig, modelId: 'DM-Happywan-prime' })
                );
            }
            return {
                ...baseConfig,
                modelId: def.id,
            };
        }
        return baseConfig;
    }

    if (modelName !== 'Grok video 3') {
        return baseConfig;
    }

    const normalizedBaseUrl = String(baseConfig.baseUrl || '').trim();
    const normalizedEndpoint = String(baseConfig.endpoint || '').trim();
    const normalizedQueryEndpoint = String(baseConfig.queryEndpoint || '').trim();
    const normalizedModelId = String(baseConfig.modelId || '').trim();

    const hasLegacyBaseUrl =
        !normalizedBaseUrl ||
        normalizedBaseUrl === EnvConfig.DEFAULT_BASE_URL ||
        /localhost:3000/i.test(normalizedBaseUrl) ||
        /api\.openai\.com/i.test(normalizedBaseUrl);
    const hasLegacyEndpoint = /^\/v1\/video(\/create)?$/i.test(normalizedEndpoint);
    const hasLegacyQuery = !normalizedQueryEndpoint || /^\/v1\/video\/query$/i.test(normalizedQueryEndpoint);
    const hasLegacyModelId = !normalizedModelId || /^grok-video-3-pro$/i.test(normalizedModelId);

    return {
        ...baseConfig,
        baseUrl: hasLegacyBaseUrl ? (def.defaultBaseUrl || baseConfig.baseUrl) : baseConfig.baseUrl,
        modelId: hasLegacyModelId ? def.id : baseConfig.modelId,
        endpoint: hasLegacyEndpoint ? def.defaultEndpoint : baseConfig.endpoint,
        queryEndpoint: hasLegacyQuery ? (def.defaultQueryEndpoint || baseConfig.queryEndpoint) : baseConfig.queryEndpoint,
    };
};

export const getModelConfig = (modelName: string): ModelConfig => {
    const def = MODEL_REGISTRY[modelName];
    if (!def) {
        return {
            baseUrl: EnvConfig.DEFAULT_BASE_URL,
            key: '', 
            modelId: '',
            endpoint: '/v1/chat/completions'
        };
    }

    if (typeof window !== 'undefined') {
        const stored = localStorage.getItem(getStorageKey(modelName));
        if (stored) {
            const parsed = JSON.parse(stored);
            const normalized = normalizeStoredModelConfig(modelName, parsed, def);
            const serializedNormalized = JSON.stringify(normalized);
            if (serializedNormalized !== stored) {
                localStorage.setItem(getStorageKey(modelName), serializedNormalized);
            }
            return normalized;
        }
        if (modelName === 'SD 2.5') {
            const legacyFallbackSD25 = localStorage.getItem(getStorageKey('SD 2.5 兜底'));
            if (legacyFallbackSD25) {
                try {
                    const parsedLegacy = JSON.parse(legacyFallbackSD25);
                    if (parsedLegacy?.key) {
                        return {
                            baseUrl: parsedLegacy.baseUrl || def.defaultBaseUrl || EnvConfig.DEFAULT_BASE_URL,
                            key: parsedLegacy.key,
                            modelId: def.id,
                            endpoint: parsedLegacy.endpoint || def.defaultEndpoint,
                            queryEndpoint: parsedLegacy.queryEndpoint || def.defaultQueryEndpoint || '',
                            downloadEndpoint: parsedLegacy.downloadEndpoint || def.defaultDownloadEndpoint || '',
                        };
                    }
                } catch (_err) {
                    // Ignore malformed legacy SD 2.5 fallback config
                }
            }
        }
        if (modelName === 'HappyWan Prime') {
            const legacyHappyWan = localStorage.getItem(getStorageKey('HappyWan'));
            if (legacyHappyWan) {
                try {
                    const parsedLegacy = JSON.parse(legacyHappyWan);
                    if (parsedLegacy?.modelId === 'DM-Happywan-prime' && parsedLegacy?.key) {
                        return {
                            baseUrl: parsedLegacy.baseUrl || def.defaultBaseUrl || EnvConfig.DEFAULT_BASE_URL,
                            key: parsedLegacy.key,
                            modelId: def.id,
                            endpoint: parsedLegacy.endpoint || def.defaultEndpoint,
                            queryEndpoint: parsedLegacy.queryEndpoint || def.defaultQueryEndpoint || '',
                            downloadEndpoint: parsedLegacy.downloadEndpoint || def.defaultDownloadEndpoint || '',
                        };
                    }
                } catch (_err) {
                    // Ignore malformed legacy config
                }
            }
        }
    }

    return {
        baseUrl: def.defaultBaseUrl || EnvConfig.DEFAULT_BASE_URL,
        key: '', 
        modelId: def.id,
        endpoint: def.defaultEndpoint,
        queryEndpoint: def.defaultQueryEndpoint || '',
        downloadEndpoint: def.defaultDownloadEndpoint || ''
    };
};

export const saveModelConfig = (modelName: string, config: ModelConfig) => {
    localStorage.setItem(getStorageKey(modelName), JSON.stringify(config));
    if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('modelConfigUpdated', { detail: { modelName } }));
    }
};

export const registerCustomModel = (key: string, def: ModelDef) => {
    MODEL_REGISTRY[key] = def;
    const current = loadCustomModels();
    current[key] = def;
    localStorage.setItem(CUSTOM_MODELS_KEY, JSON.stringify(current));
    if (typeof window !== 'undefined') {
        window.dispatchEvent(new Event('modelRegistryUpdated'));
    }
};
