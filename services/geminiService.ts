
import { MODEL_REGISTRY, getModelConfig, saveModelConfig, registerCustomModel } from "./mode/config";
import type { ModelConfig, OnTaskCreatedCallback } from "./mode/types";
import { IMAGE_HANDLERS, BananaHandler, Flux2Handler } from "./mode/image/configurations";
import { VIDEO_HANDLERS, KlingStandardHandler } from "./mode/video/configurations";
import { constructUrl, fetchThirdParty } from "./mode/network";
import type { NodeInputMedia } from "../types";

// Re-export for UI
export { MODEL_REGISTRY, getModelConfig, saveModelConfig, ModelConfig, registerCustomModel };

// --- Generators ---

export const generateCreativeDescription = async (input: string, mode: 'IMAGE' | 'VIDEO'): Promise<string> => {
  const config = getModelConfig('BananaPro'); 
  if (!config.key) return input;
  const prompt = `Optimize this ${mode.toLowerCase()} description for professional AI generation. Input: "${input}". Provide ONLY the optimized prompt text.`;
  try {
     const payload = { model: 'gemini-2.0-flash-exp', messages: [{ role: 'user', content: prompt }] };
     const url = constructUrl(config.baseUrl, '/v1/chat/completions');
     const res = await fetchThirdParty(url, 'POST', payload, config);
     return res.choices?.[0]?.message?.content || input;
  } catch (e) {
    return input;
  }
};

export const generateImage = async (
    prompt: string, 
    aspectRatio: string = "1:1", 
    modelName: string = "BananaPro", 
    resolution: string = "1k", 
    count: number = 1,
    inputImages: string[] = [],
    promptOptimize: boolean = false,
    quality?: string,
    options?: { onTaskCreated?: OnTaskCreatedCallback; signal?: AbortSignal }
): Promise<string[]> => {
  let handler = IMAGE_HANDLERS[modelName];
  
  // Fallback for custom models
  if (!handler) {
      const def = MODEL_REGISTRY[modelName];
      if (def) {
          if (def.type === 'CHAT') handler = BananaHandler;
          else handler = Flux2Handler; // Default to Generic Image Gen
      }
  }
  
  if (!handler) handler = IMAGE_HANDLERS['BananaPro'];

  const config = getModelConfig(modelName);
  
  try {
      const result = await handler.generate(config, prompt, {
          aspectRatio,
          resolution,
          inputImages,
          count,
          promptOptimize,
          quality,
          modelName,
          onTaskCreated: options?.onTaskCreated,
          signal: options?.signal,
      });
      return Array.isArray(result) ? result : [result];
  } catch (e) {
    console.error(`Error generating image with ${modelName}`, e);
    throw e;
  }
};

export const generateVideo = async (
    prompt: string, 
    inputImages: string[] = [], 
    inputMedia: NodeInputMedia[] = [],
    aspectRatio: string = "16:9", 
    modelName: string = "SD 2.5", 
    resolution: string = "720p", 
    size: string = "",
    duration: string = "5s",
    count: number = 1,
    promptOptimize: boolean = false,
    isStartEndMode: boolean = false,
    isReferenceMode: boolean = false,
    options?: { onTaskCreated?: OnTaskCreatedCallback; signal?: AbortSignal }
): Promise<string[]> => {
    let handler = VIDEO_HANDLERS[modelName];
    
    // Fallback for custom models
    if (!handler) {
        const def = MODEL_REGISTRY[modelName];
        if (def) {
            handler = KlingStandardHandler;
        }
    }

    if (!handler) handler = VIDEO_HANDLERS['SD 2.5'] || KlingStandardHandler;

    const config = getModelConfig(modelName);
    
    try {
        const result = await handler.generate(config, prompt, { 
            aspectRatio,
            resolution,
            size,
            duration,
            inputImages,
            inputMedia,
            isStartEndMode,
            isReferenceMode,
            count,
            promptOptimize,
            modelName,
            onTaskCreated: options?.onTaskCreated,
            signal: options?.signal,
        });
        return Array.isArray(result) ? result : [result];
    } catch (e) {
        console.error(`Error generating video with ${modelName}`, e);
        throw e;
    }
};
