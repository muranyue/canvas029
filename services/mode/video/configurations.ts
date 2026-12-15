
import { VideoModelRules, ModelConfig } from "../types";
import { generateGenericVideo, generateVeo3Video, generateGrokVideo } from "./veo";
import { generateMinimaxH3Video, generateMinimaxVideo } from "./minimax";
import { generateSeedanceVideo } from "./seedance";
import { generateKlingO1Video, generateKlingStandardVideo } from "./kling";
import { generateAlibailianVideo } from "./alibailian";
import { generateViduVideo } from "./vidu";
import { generateSD20Video, generateSD20FastVideo, generateSD25Video, generateSD25FastVideo } from "./sd25";
import { generateHappyWanVideo, generateHappyWanPrimeVideo } from "./happywan";
import { fetchThirdParty, constructUrl } from "../network";

// --- Base Rules ---
const BASE_RATIOS = ['1:1', '3:4', '4:3', '9:16', '16:9'];
const EXTENDED_RATIOS = ['1:1', '3:4', '4:3', '9:16', '16:9', '21:9', '9:21'];
const DURATIONS_STD = ['5s', '10s'];
const RESOLUTIONS_STD = ['720p', '1080p'];

// --- Helper for Chat-based Video (Doubao/KlingO1) ---
const generateChatVideo = async (config: ModelConfig, prompt: string) => {
    const messages = [{ role: 'user', content: `Generate a video: ${prompt}` }];
    const payload = { model: config.modelId, messages, stream: false };
    const url = constructUrl(config.baseUrl, config.endpoint);
    const res = await fetchThirdParty(url, 'POST', payload, config, { timeout: 600000 });
    return res.choices?.[0]?.message?.content;
};

// --- Model Specific Implementations ---

export const VeoFastHandler = {
    rules: { resolutions: ['720p', '4k'], durations: ['8s'], ratios: ['16:9', '9:16'], maxInputImages: 2 },
    generate: async (cfg: ModelConfig, prompt: string, params: any) => {
        const isStartEndMode = !!params.isStartEndMode;
        const rawImages = params.inputImages || [];
        const images = isStartEndMode
            ? (rawImages.length > 1 ? [rawImages[0], rawImages[rawImages.length - 1]] : rawImages.slice(0, 1))
            : rawImages.slice(0, 1);
        const newCfg = { ...cfg, modelId: cfg.modelId || 'veo3.1', endpoint: '/v1/video/create', queryEndpoint: '/v1/video/query' };
        return await generateVeo3Video(newCfg, prompt, params.aspectRatio, params.duration, images, false, isStartEndMode, true, {
            onTaskCreated: params.onTaskCreated,
            signal: params.signal,
            modelName: params.modelName || 'Veo 3.1 Fast',
        });
    }
};

export const VeoProHandler = {
    rules: { resolutions: ['720p', '4k'], durations: ['8s'], ratios: ['16:9', '9:16'], maxInputImages: 1 },
    generate: async (cfg: ModelConfig, prompt: string, params: any) => {
        const isStartEndMode = !!params.isStartEndMode;
        const images = (params.inputImages || []).slice(0, 1);
        const newCfg = { ...cfg, modelId: cfg.modelId || 'veo3.1-pro', endpoint: '/v1/video/create', queryEndpoint: '/v1/video/query' };
        return await generateVeo3Video(newCfg, prompt, params.aspectRatio, params.duration, images, false, isStartEndMode, false, {
            onTaskCreated: params.onTaskCreated,
            signal: params.signal,
            modelName: params.modelName || 'Veo 3.1 Pro',
        });
    }
};

export const VeoOmniFlashHandler = {
    rules: { resolutions: ['720p', '4k'], durations: ['8s'], ratios: ['16:9', '9:16'], maxInputImages: 2 },
    generate: async (cfg: ModelConfig, prompt: string, params: any) => {
        const isStartEndMode = !!params.isStartEndMode;
        const rawImages = params.inputImages || [];
        const images = isStartEndMode
            ? (rawImages.length > 1 ? [rawImages[0], rawImages[rawImages.length - 1]] : rawImages.slice(0, 1))
            : rawImages.slice(0, 1);
        const newCfg = { ...cfg, modelId: cfg.modelId || 'omni-flash', endpoint: '/v1/video/create', queryEndpoint: '/v1/video/query' };
        return await generateVeo3Video(newCfg, prompt, params.aspectRatio, params.duration, images, false, isStartEndMode, true, {
            onTaskCreated: params.onTaskCreated,
            signal: params.signal,
            modelName: params.modelName || 'omni-flash',
        });
    }
};

export const HailuoHandler = {
    rules: { resolutions: ['768p', '1080p'], durations: ['6s'], ratios: ['16:9', '9:16', '1:1'], maxInputImages: 2, hasPromptExtend: true },
    generate: async (cfg: ModelConfig, prompt: string, params: any) => {
        return await generateMinimaxVideo(cfg, prompt, params.aspectRatio, params.inputImages, params.isStartEndMode, params.promptOptimize, {
            onTaskCreated: params.onTaskCreated,
            signal: params.signal,
            modelName: params.modelName || 'Hailuo 2.3',
        });
    }
};

const MINMAX_H3_DURATIONS = ['3s', '4s', '5s', '6s', '7s', '8s', '9s', '10s', '11s', '12s', '13s', '14s', '15s'];

export const MinmaxH3Handler = {
    rules: { resolutions: ['768p'], durations: MINMAX_H3_DURATIONS, ratios: ['16:9', '9:16'], maxInputImages: 9 },
    generate: async (cfg: ModelConfig, prompt: string, params: any) => {
        const mediaInputs = Array.isArray(params.inputMedia)
            ? params.inputMedia
            : (Array.isArray(params.inputImages)
                ? params.inputImages.map((src: string) => ({ src, isVideo: false }))
                : []);
        return await generateMinimaxH3Video(
            cfg,
            prompt,
            params.aspectRatio,
            params.duration,
            mediaInputs,
            !!params.isStartEndMode,
            !!params.isReferenceMode,
            {
                onTaskCreated: params.onTaskCreated,
                signal: params.signal,
                modelName: params.modelName || 'Minmax H3',
            }
        );
    }
};

export const KlingO1Handler = {
    rules: { resolutions: ['1080p'], durations: ['5s', '10s'], ratios: ['16:9', '9:16', '1:1'], maxInputImages: 2, hasPromptExtend: true },
    generate: async (cfg: ModelConfig, prompt: string, params: any) => {
        return await generateKlingO1Video(cfg, params.modelName || 'Kling O1 Std', prompt, params.aspectRatio, params.resolution, params.duration, params.inputImages, params.isStartEndMode, params.promptOptimize, {
            onTaskCreated: params.onTaskCreated,
            signal: params.signal,
        });
    }
};

export const KlingO1StdHandler = {
     ...KlingO1Handler,
     generate: async (cfg: ModelConfig, prompt: string, params: any) => {
         return await generateKlingO1Video(cfg, 'Kling O1 Std', prompt, params.aspectRatio, params.resolution, params.duration, params.inputImages, params.isStartEndMode, params.promptOptimize, {
             onTaskCreated: params.onTaskCreated,
             signal: params.signal,
         });
     }
};

export const KlingO1ProHandler = {
     ...KlingO1Handler,
     generate: async (cfg: ModelConfig, prompt: string, params: any) => {
         return await generateKlingO1Video(cfg, 'Kling O1 Pro', prompt, params.aspectRatio, params.resolution, params.duration, params.inputImages, params.isStartEndMode, params.promptOptimize, {
             onTaskCreated: params.onTaskCreated,
             signal: params.signal,
         });
     }
};

export const KlingStandardHandler = {
    rules: { resolutions: ['720p', '1080p'], durations: ['5s', '10s'], ratios: ['16:9', '9:16'], maxInputImages: 2, hasPromptExtend: true },
    generate: async (cfg: ModelConfig, prompt: string, params: any) => {
         // Fallback default
         return await generateKlingStandardVideo(cfg, params.modelName || 'Kling 2.5 Std', prompt, params.aspectRatio, params.duration, params.inputImages, params.isStartEndMode, params.promptOptimize, {
             onTaskCreated: params.onTaskCreated,
             signal: params.signal,
         });
    }
};

export const Kling25StdHandler = {
    ...KlingStandardHandler,
    generate: async (cfg: ModelConfig, prompt: string, params: any) => {
        return await generateKlingStandardVideo(cfg, 'Kling 2.5 Std', prompt, params.aspectRatio, params.duration, params.inputImages, params.isStartEndMode, params.promptOptimize, {
            onTaskCreated: params.onTaskCreated,
            signal: params.signal,
        });
    }
};

export const Kling25ProHandler = {
    ...KlingStandardHandler,
    generate: async (cfg: ModelConfig, prompt: string, params: any) => {
        return await generateKlingStandardVideo(cfg, 'Kling 2.5 Pro', prompt, params.aspectRatio, params.duration, params.inputImages, params.isStartEndMode, params.promptOptimize, {
            onTaskCreated: params.onTaskCreated,
            signal: params.signal,
        });
    }
};

export const Kling26ProNSHandler = {
    ...KlingStandardHandler,
    generate: async (cfg: ModelConfig, prompt: string, params: any) => {
        return await generateKlingStandardVideo(cfg, 'Kling 2.6 ProNS', prompt, params.aspectRatio, params.duration, params.inputImages, params.isStartEndMode, params.promptOptimize, {
            onTaskCreated: params.onTaskCreated,
            signal: params.signal,
        });
    }
};

export const Kling26ProYSHandler = {
    ...KlingStandardHandler,
    generate: async (cfg: ModelConfig, prompt: string, params: any) => {
        return await generateKlingStandardVideo(cfg, 'Kling 2.6 ProYS', prompt, params.aspectRatio, params.duration, params.inputImages, params.isStartEndMode, params.promptOptimize, {
            onTaskCreated: params.onTaskCreated,
            signal: params.signal,
        });
    }
};


export const SeedanceHandler = {
    rules: { resolutions: ['480p', '720p', '1080p'], durations: ['5s', '7s', '10s'], ratios: EXTENDED_RATIOS, maxInputImages: 2 },
    generate: async (cfg: ModelConfig, prompt: string, params: any) => {
        return await generateSeedanceVideo(cfg, prompt, params.aspectRatio, params.resolution, params.duration, params.inputImages, params.isStartEndMode, {
            onTaskCreated: params.onTaskCreated,
            signal: params.signal,
            modelName: params.modelName || 'Jmeng 3.5',
        });
    }
};

export const WanHandler = {
    rules: { resolutions: ['720p', '1080p'], durations: ['5s', '10s'], ratios: BASE_RATIOS, maxInputImages: 1 },
    generate: async (cfg: ModelConfig, prompt: string, params: any) => {
        return await generateAlibailianVideo(cfg, prompt, params.resolution, params.duration, params.inputImages, {
            onTaskCreated: params.onTaskCreated,
            signal: params.signal,
            modelName: params.modelName || 'Wan2.6',
        });
    }
};

const HAPPYWAN_DURATIONS = Array.from({ length: 42 }, (_, index) => `${index + 4}s`);

export const HappyWanHandler = {
    rules: {
        resolutions: ['480p', '720p', '1080p'],
        durations: HAPPYWAN_DURATIONS,
        ratios: ['16:9', '9:16', '4:3', '3:4', '1:1', '21:9', 'adaptive'],
        maxInputImages: 50
    },
    generate: async (cfg: ModelConfig, prompt: string, params: any) => {
        const mediaInputs = Array.isArray(params.inputMedia)
            ? params.inputMedia
            : (Array.isArray(params.inputImages)
                ? params.inputImages.map((src: string) => ({ src, isVideo: false }))
                : []);
        return await generateHappyWanVideo(
            cfg,
            prompt,
            params.aspectRatio,
            params.resolution,
            params.duration,
            mediaInputs,
            !!params.isStartEndMode,
            {
                onTaskCreated: params.onTaskCreated,
                signal: params.signal,
                modelName: params.modelName || 'HappyWan',
            }
        );
    }
};

export const HappyWanPrimeHandler = {
    rules: {
        resolutions: ['720p'],
        durations: HAPPYWAN_DURATIONS,
        ratios: ['16:9', '9:16', '1:1', '4:3', '3:4', '21:9'],
        maxInputImages: 50
    },
    generate: async (cfg: ModelConfig, prompt: string, params: any) => {
        const mediaInputs = Array.isArray(params.inputMedia)
            ? params.inputMedia
            : (Array.isArray(params.inputImages)
                ? params.inputImages.map((src: string) => ({ src, isVideo: false }))
                : []);
        return await generateHappyWanPrimeVideo(
            cfg,
            prompt,
            params.aspectRatio,
            params.resolution,
            params.duration,
            mediaInputs,
            {
                onTaskCreated: params.onTaskCreated,
                signal: params.signal,
                modelName: params.modelName || 'HappyWan Prime',
            }
        );
    }
};

export const Grok3Handler = {
    rules: { resolutions: ['720p', '1080p'], durations: ['6s', '10s'], ratios: ['1:1', '3:2', '2:3'], maxInputImages: 8 },
    generate: async (cfg: ModelConfig, prompt: string, params: any) => {
        return await generateGrokVideo(cfg, prompt, params.aspectRatio, params.size || params.resolution, params.duration, params.inputImages, {
            onTaskCreated: params.onTaskCreated,
            signal: params.signal,
            modelName: params.modelName || 'Grok video 3',
        });
    }
};

export const ViduHandler = {
    rules: { resolutions: ['720p', '1080p'], durations: ['1s', '2s', '3s', '4s', '5s', '6s', '7s', '8s', '9s', '10s', '11s', '12s', '13s', '14s', '15s', '16s'], ratios: ['1:1', '16:9', '9:16'], maxInputImages: 2, hasPromptExtend: true },
    generate: async (cfg: ModelConfig, prompt: string, params: any) => {
        return await generateViduVideo(
            cfg,
            prompt,
            params.aspectRatio,
            params.resolution,
            params.duration,
            params.inputImages,
            params.isStartEndMode,
            params.isReferenceMode,
            params.promptOptimize,
            {
                onTaskCreated: params.onTaskCreated,
                signal: params.signal,
                modelName: params.modelName || 'Vidu Q3',
            }
        );
    }
};

export const ViduQ2Handler = {
    ...ViduHandler,
    rules: { resolutions: ['720p', '1080p'], durations: ['1s', '2s', '3s', '4s', '5s', '6s', '7s', '8s', '9s', '10s'], ratios: ['1:1', '16:9', '9:16'], maxInputImages: 2, hasPromptExtend: true }
};

export const ViduQ3Handler = {
    ...ViduHandler,
    rules: { resolutions: ['720p', '1080p'], durations: ['1s', '2s', '3s', '4s', '5s', '6s', '7s', '8s', '9s', '10s', '11s', '12s', '13s', '14s', '15s', '16s'], ratios: ['1:1', '16:9', '9:16'], maxInputImages: 2, hasPromptExtend: true }
};

const SD20_DURATIONS = Array.from({ length: 12 }, (_, index) => `${index + 4}s`);

export const SD20Handler = {
    rules: {
        resolutions: ['480p', '720p', '1080p', '4K'],
        durations: SD20_DURATIONS,
        ratios: ['16:9', '9:16', '1:1', '4:3', '3:4', '21:9'],
        maxInputImages: 9
    },
    generate: async (cfg: ModelConfig, prompt: string, params: any) => {
        const mediaInputs = Array.isArray(params.inputMedia)
            ? params.inputMedia
            : (Array.isArray(params.inputImages)
                ? params.inputImages.map((src: string) => ({ src, isVideo: false }))
                : []);
        return await generateSD20Video(
            cfg,
            prompt,
            params.aspectRatio,
            params.resolution,
            params.duration,
            mediaInputs,
            {
                onTaskCreated: params.onTaskCreated,
                signal: params.signal,
                modelName: params.modelName || 'SD 2.0',
            }
        );
    }
};

export const SD20FastHandler = {
    rules: {
        resolutions: ['480p', '720p'],
        durations: SD20_DURATIONS,
        ratios: ['16:9', '9:16', '4:3', '3:4', '1:1', '21:9', 'auto'],
        maxInputImages: 9
    },
    generate: async (cfg: ModelConfig, prompt: string, params: any) => {
        const mediaInputs = Array.isArray(params.inputMedia)
            ? params.inputMedia
            : (Array.isArray(params.inputImages)
                ? params.inputImages.map((src: string) => ({ src, isVideo: false }))
                : []);
        return await generateSD20FastVideo(
            cfg,
            prompt,
            params.aspectRatio,
            params.resolution,
            params.duration,
            mediaInputs,
            !!params.isStartEndMode,
            {
                onTaskCreated: params.onTaskCreated,
                signal: params.signal,
                modelName: params.modelName || 'SD 2.0 Fast',
            }
        );
    }
};

const SD25_DURATIONS = Array.from({ length: 27 }, (_, index) => `${index + 4}s`);

export const SD25Handler = {
    rules: {
        resolutions: ['480p', '720p', '1080p'],
        durations: SD25_DURATIONS,
        ratios: ['16:9', '9:16', '4:3', '3:4', '1:1', '21:9'],
        maxInputImages: 30
    },
    generate: async (cfg: ModelConfig, prompt: string, params: any) => {
        const mediaInputs = Array.isArray(params.inputMedia)
            ? params.inputMedia
            : (Array.isArray(params.inputImages)
                ? params.inputImages.map((src: string) => ({ src, isVideo: false }))
                : []);
        return await generateSD25Video(
            cfg,
            prompt,
            params.aspectRatio,
            params.resolution,
            params.duration,
            mediaInputs,
            !!params.isStartEndMode,
            {
                onTaskCreated: params.onTaskCreated,
                signal: params.signal,
                modelName: params.modelName || 'SD 2.5',
            }
        );
    }
};

export const SD25FastHandler = {
    rules: {
        resolutions: ['480p', '720p'],
        durations: SD25_DURATIONS,
        ratios: ['16:9', '9:16', '1:1', '4:3', '3:4', '21:9'],
        maxInputImages: 10
    },
    generate: async (cfg: ModelConfig, prompt: string, params: any) => {
        const mediaInputs = Array.isArray(params.inputMedia)
            ? params.inputMedia
            : (Array.isArray(params.inputImages)
                ? params.inputImages.map((src: string) => ({ src, isVideo: false }))
                : []);
        return await generateSD25FastVideo(
            cfg,
            prompt,
            params.aspectRatio,
            params.resolution,
            params.duration,
            mediaInputs,
            {
                onTaskCreated: params.onTaskCreated,
                signal: params.signal,
                modelName: params.modelName || 'SD 2.5 Fast',
            }
        );
    }
};

export const VIDEO_HANDLERS: Record<string, any> = {
    'Veo 3.1 Fast': VeoFastHandler,
    'Veo 3.1 Pro': VeoProHandler,
    'omni-flash': VeoOmniFlashHandler,
    'Hailuo 2.0': HailuoHandler,
    'Hailuo 2.3': HailuoHandler,
    'Minmax H3': MinmaxH3Handler,
    
    // Kling O1
    'Kling O1 Std': KlingO1StdHandler,
    'Kling O1 Pro': KlingO1ProHandler,
    
    // Kling 2.5
    'Kling 2.5 Std': Kling25StdHandler,
    'Kling 2.5 Pro': Kling25ProHandler,
    
    // Kling 2.6
    'Kling 2.6 ProNS': Kling26ProNSHandler,
    'Kling 2.6 ProYS': Kling26ProYSHandler,
    
    'Jmeng 3.5': SeedanceHandler,

    'Wan2.6': WanHandler,
    'Wan2.5': WanHandler,
    'HappyWan': HappyWanHandler,
    'HappyWan Prime': HappyWanPrimeHandler,
    
    'Grok video 3': Grok3Handler,
    
    'Vidu Q2 Pro': ViduQ2Handler,
    'Vidu Q2 Turbo': ViduQ2Handler,
    'Vidu Q3': ViduQ3Handler,
    'Vidu Q3 Pro': ViduQ3Handler,
    'Vidu Q3 Turbo': ViduQ3Handler,
    'SD 2.0 Fast': SD20FastHandler,
    'SD 2.0': SD20Handler,
    'SD 2.5': SD25Handler,
    'SD 2.5 Fast': SD25FastHandler
};
