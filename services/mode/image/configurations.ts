
import { ImageModelRules, ModelConfig } from "../types";
import { generateBananaChatImage, generateBananaEdit } from "./banana";
import { generateStandardImage, generateMjModal, generateGptImage2 } from "./flux";
import { generateSeedream55Image } from "./seedream";
import { calculateImageSize } from "./rules";

// --- Base Rules ---
const BASE_RATIOS = ['1:1', '3:4', '4:3', '9:16', '16:9'];
const EXTENDED_RATIOS = ['1:1', '3:4', '4:3', '9:16', '16:9', '21:9', '9:21'];
const BANANA2_RATIOS = [...EXTENDED_RATIOS, '1:4', '4:1', '1:8', '8:1'];
const GPT_IMAGE_2_RATIOS = ['1:1', '3:4', '4:3', '16:9', '9:16', '21:9'];

// --- Model Specific Implementations ---

export const BananaProHandler = {
    rules: { resolutions: ['1k', '2k', '4k'], ratios: BASE_RATIOS },
    generate: async (cfg: ModelConfig, prompt: string, params: any) => {
        const size = calculateImageSize(params.aspectRatio, params.resolution, 'BananaPro');
        return await generateBananaChatImage(cfg, prompt, params.aspectRatio, params.resolution, size, params.inputImages);
    }
};

export const BananaProEditHandler = {
    rules: { resolutions: ['1k', '2k', '4k'], ratios: EXTENDED_RATIOS, supportsEdit: true },
    generate: async (cfg: ModelConfig, prompt: string, params: any) => {
        return await generateBananaEdit(cfg, prompt, params.aspectRatio, params.resolution, params.inputImages, {
            onTaskCreated: params.onTaskCreated,
            signal: params.signal,
            modelName: params.modelName || 'Banana Pro Edit',
        });
    }
};

export const Banana2Handler = {
    rules: { resolutions: ['1k', '2k', '4k'], ratios: BANANA2_RATIOS, supportsEdit: true },
    generate: async (cfg: ModelConfig, prompt: string, params: any) => {
        return await generateBananaEdit(cfg, prompt, params.aspectRatio, params.resolution, params.inputImages, {
            onTaskCreated: params.onTaskCreated,
            signal: params.signal,
            modelName: params.modelName || 'Banana 2',
        });
    }
};

export const BananaHandler = {
    rules: { resolutions: ['1k'], ratios: BASE_RATIOS },
    generate: async (cfg: ModelConfig, prompt: string, params: any) => {
        const size = calculateImageSize(params.aspectRatio, '1k', 'Banana');
        return await generateBananaChatImage(cfg, prompt, params.aspectRatio, '1k', size, params.inputImages);
    }
};

export const Flux2Handler = {
    rules: { resolutions: ['1k', '2k'], ratios: BASE_RATIOS },
    generate: async (cfg: ModelConfig, prompt: string, params: any) => {
        const size = calculateImageSize(params.aspectRatio, params.resolution, 'Flux2');
        return await generateStandardImage(cfg, { id: 'flux', name: 'Flux', type: 'IMAGE_GEN' } as any, prompt, params.aspectRatio, params.resolution, size, params.inputImages, params.count, params.promptOptimize);
    }
};

export const Jimeng45Handler = {
    rules: { resolutions: ['2k', '4k'], ratios: BASE_RATIOS },
    generate: async (cfg: ModelConfig, prompt: string, params: any) => {
        const effectiveResolution = params.resolution === '4k' ? '4k' : '2k';
        const size = calculateImageSize(params.aspectRatio, effectiveResolution, 'Jmeng 4.5');
        return await generateStandardImage(cfg, { id: 'doubao', name: 'Doubao', type: 'IMAGE_GEN' } as any, prompt, params.aspectRatio, effectiveResolution, size, params.inputImages, params.count, params.promptOptimize);
    }
};

export const Jimeng4Handler = {
    rules: { resolutions: ['2k', '4k'], ratios: BASE_RATIOS },
    generate: async (cfg: ModelConfig, prompt: string, params: any) => {
        const effectiveResolution = params.resolution === '4k' ? '4k' : '2k';
        const size = calculateImageSize(params.aspectRatio, effectiveResolution, 'Jmeng 4');
        return await generateStandardImage(cfg, { id: 'doubao', name: 'Doubao', type: 'IMAGE_GEN' } as any, prompt, params.aspectRatio, effectiveResolution, size, params.inputImages, params.count, params.promptOptimize);
    }
};

export const Seedream55Handler = {
    rules: { resolutions: ['2k'], ratios: ['16:9', '9:16', '21:9'], supportsEdit: true },
    generate: async (cfg: ModelConfig, prompt: string, params: any) => {
        return await generateSeedream55Image(cfg, prompt, params.aspectRatio, params.inputImages || [], params.count || 1);
    }
};

export const MJHandler = {
    rules: { resolutions: ['1k'], ratios: BASE_RATIOS },
    generate: async (cfg: ModelConfig, prompt: string, params: any) => {
        return await generateMjModal(cfg, prompt, params.aspectRatio);
    }
};

export const GPTImage2Handler = {
    rules: { resolutions: ['1k', '2k', '4k'], ratios: GPT_IMAGE_2_RATIOS, supportsEdit: true, qualityOptions: ['low', 'medium', 'high'] },
    generate: async (cfg: ModelConfig, prompt: string, params: any) => {
        const size = calculateImageSize(params.aspectRatio, params.resolution || '1k', 'GPT Image 2');
        return await generateGptImage2(cfg, prompt, size, params.inputImages || [], params.count || 1, params.quality);
    }
};

export const ZimageHandler = {
    rules: { resolutions: ['1k'], ratios: BASE_RATIOS },
    generate: async (cfg: ModelConfig, prompt: string, params: any) => {
        const size = calculateImageSize(params.aspectRatio, '1k', 'Zimage');
        return await generateStandardImage(cfg, { id: 'z-image', name: 'Zimage', type: 'IMAGE_GEN' } as any, prompt, params.aspectRatio, '1k', size, params.inputImages, params.count, params.promptOptimize);
    }
};

export const QwenEditHandler = {
    rules: { resolutions: ['1k'], ratios: BASE_RATIOS },
    generate: async (cfg: ModelConfig, prompt: string, params: any) => {
        const size = calculateImageSize(params.aspectRatio, '1k', 'Qwen');
        return await generateStandardImage(cfg, { id: 'qwen', name: 'Qwen', type: 'IMAGE_GEN' } as any, prompt, params.aspectRatio, '1k', size, params.inputImages, params.count, params.promptOptimize);
    }
};

export const IMAGE_HANDLERS: Record<string, any> = {
    'BananaPro': BananaProHandler,
    'Banana Pro Edit': BananaProEditHandler,
    'Banana 2': Banana2Handler,
    'Banana': BananaHandler,
    'Flux2': Flux2Handler,
    'Jmeng 4.5': Jimeng45Handler,
    'Jmeng 4': Jimeng4Handler,
    'Seedream 5.5': Seedream55Handler,
    'Midjourney': MJHandler,
    'GPT Image 2': GPTImage2Handler,
    'GPT Image 2.5 Flare': GPTImage2Handler,
    'GPT Image 2.5 Sunburst': GPTImage2Handler,
    'GPT Image 2.6 Flare': GPTImage2Handler,
    'GPT Image 2.6 Sunburst': GPTImage2Handler,
    'Zimage': ZimageHandler,
    'Qwenedit': QwenEditHandler
};
