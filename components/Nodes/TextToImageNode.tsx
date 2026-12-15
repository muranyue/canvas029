
import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { NodeData, NodeInputMedia } from '../../types';
import { Icons } from '../Icons';
import { getModelConfig, MODEL_REGISTRY } from '../../services/geminiService';
import { IMAGE_HANDLERS } from '../../services/mode/image/configurations';
import { getPublishedImagePriceEstimate } from '../../services/mode/video/pricing';
import {
    computeLivePriceEstimate,
    fetchLivePricingCatalog,
    getCachedLiveCatalogGroup,
    getCachedLiveModelPricing,
} from '../../services/mode/livePricing';
import { LocalEditableTitle, LocalMediaStack, LoadingOverlay } from './Shared/LocalNodeComponents';
import { ModelPickerPopover } from './Shared/ModelPickerPopover';
import { ImageParamsPopover, BatchCountPopover, ReferenceInputStrip } from './Shared/NodeParamPopover';
import { RichPromptEditor, type RichPromptEditorHandle } from './Shared/RichPromptEditor';
import { useAnimatedRatioResize, RatioMorphOverlay } from './Shared/useAnimatedRatioResize';

const normalizePromptInput = (value: string): string =>
    String(value || '')
        .replace(/\u200B/g, '')
        .replace(/\u00A0/g, ' ');

interface TextToImageNodeProps {
  data: NodeData;
  updateData: (id: string, updates: Partial<NodeData>) => void;
  onGenerate: (id: string, overrides?: Partial<NodeData>) => void;
  selected?: boolean;
  showControls?: boolean;
  inputs?: NodeInputMedia[];
  onRemoveInput?: (connectionId: string) => void;
  onOpenAssetPicker?: (nodeId: string) => void;
  onCrop?: (id: string) => void;
  onMaximize?: (id: string, media?: { url: string; type: 'image' | 'video' }) => void;
  onDownload?: (id: string) => void;
  onDelete?: (id: string) => void;
  isDark?: boolean;
  isSelecting?: boolean;
}

export const TextToImageNode: React.FC<TextToImageNodeProps> = ({
    data, updateData, onGenerate, selected, showControls, inputs = [], onRemoveInput, onOpenAssetPicker, onCrop, onMaximize, onDownload, onDelete, isDark = true, isSelecting
}) => {
    const [activeDropdown, setActiveDropdown] = useState<string | null>(null);
    const [deferredInputs, setDeferredInputs] = useState(false);
    const [isConfigured, setIsConfigured] = useState(true);
    const [imageModels, setImageModels] = useState<string[]>([]);
    const [configStatusMap, setConfigStatusMap] = useState<Record<string, boolean>>({});
    const [configVersion, setConfigVersion] = useState(0);
    const [promptDraft, setPromptDraft] = useState(() => normalizePromptInput(data.prompt || ''));
    const inputRef = useRef<RichPromptEditorHandle>(null);
    const promptDraftRef = useRef(promptDraft);
    const latestGenerationConfigRef = useRef<Partial<NodeData>>({
        prompt: data.prompt,
        model: data.model,
        aspectRatio: data.aspectRatio,
        resolution: data.resolution,
        quality: data.quality,
        count: data.count,
        promptOptimize: data.promptOptimize,
    });

    const isSelectedAndStable = selected && !isSelecting;

    const checkConfig = useCallback(() => {
        const mName = data.model || 'BananaPro';
        const cfg = getModelConfig(mName);
        setIsConfigured(!!cfg.key);

        const statusMap: Record<string, boolean> = {};
        Object.keys(MODEL_REGISTRY).forEach((k) => {
            if (MODEL_REGISTRY[k].category === 'IMAGE') {
                statusMap[k] = !!getModelConfig(k).key;
            }
        });
        setConfigStatusMap(statusMap);
        setConfigVersion((v) => v + 1);
    }, [data.model]);

    const updateModels = useCallback(() => {
        const models = Object.keys(MODEL_REGISTRY).filter(k => MODEL_REGISTRY[k].category === 'IMAGE');
        setImageModels(models);
        checkConfig();
    }, [checkConfig]);

    useEffect(() => { 
        checkConfig(); 
        updateModels();
        window.addEventListener('modelConfigUpdated', checkConfig); 
        window.addEventListener('modelRegistryUpdated', updateModels);
        return () => {
            window.removeEventListener('modelConfigUpdated', checkConfig);
            window.removeEventListener('modelRegistryUpdated', updateModels);
        };
    }, [checkConfig, updateModels]);

    useEffect(() => { if (isSelectedAndStable && showControls) { const t = setTimeout(() => setDeferredInputs(true), 100); return () => clearTimeout(t); } else setDeferredInputs(false); }, [isSelectedAndStable, showControls]);

    const applyImmediateNodeUpdates = useCallback((updates: Partial<NodeData>) => {
        latestGenerationConfigRef.current = { ...latestGenerationConfigRef.current, ...updates };
        updateData(data.id, updates);
    }, [data.id, updateData]);

    const commitPromptToNode = useCallback((nextPrompt?: string) => {
        const normalizedValue = normalizePromptInput(nextPrompt ?? promptDraftRef.current);
        promptDraftRef.current = normalizedValue;
        setPromptDraft(prev => (prev === normalizedValue ? prev : normalizedValue));
        latestGenerationConfigRef.current = { ...latestGenerationConfigRef.current, prompt: normalizedValue };
        updateData(data.id, { prompt: normalizedValue });
        return normalizedValue;
    }, [data.id, updateData]);

    useEffect(() => {
        latestGenerationConfigRef.current = {
            ...latestGenerationConfigRef.current,
            prompt: data.prompt,
            model: data.model,
            aspectRatio: data.aspectRatio,
            resolution: data.resolution,
            quality: data.quality,
            count: data.count,
            promptOptimize: data.promptOptimize,
        };
    }, [data.prompt, data.model, data.aspectRatio, data.resolution, data.quality, data.count, data.promptOptimize]);

    useEffect(() => {
        promptDraftRef.current = promptDraft;
    }, [promptDraft]);

    useEffect(() => {
        const normalizedExternalPrompt = normalizePromptInput(data.prompt || '');
        if (normalizedExternalPrompt === promptDraftRef.current) {
            return;
        }
        setPromptDraft(normalizedExternalPrompt);
        promptDraftRef.current = normalizedExternalPrompt;
    }, [data.prompt]);

    useEffect(() => {
        if (!isSelectedAndStable || !showControls) {
            commitPromptToNode();
        }
    }, [commitPromptToNode, isSelectedAndStable, showControls]);

    const handlePromptChange = useCallback((value: string) => {
        const normalizedValue = normalizePromptInput(value);
        setPromptDraft(normalizedValue);
        promptDraftRef.current = normalizedValue;
    }, []);

    const triggerGenerate = useCallback(() => {
        if (data.isLoading || !isConfigured) return;
        const committedPrompt = commitPromptToNode();
        const generationOverrides: Partial<NodeData> = {
            ...latestGenerationConfigRef.current,
            prompt: committedPrompt,
        };
        window.setTimeout(() => onGenerate(data.id, generationOverrides), 0);
    }, [commitPromptToNode, data.id, data.isLoading, isConfigured, onGenerate]);

    // Get Rules for current model
    const currentModel = data.model || 'BananaPro';
    const handler = IMAGE_HANDLERS[currentModel] || IMAGE_HANDLERS['BananaPro']; // Fallback rules
    const rules = handler.rules;
    const supportedResolutions = rules.resolutions || ['1k'];
    const supportedRatios = rules.ratios || ['1:1', '16:9'];
    const qualityOptions = rules.qualityOptions || [];
    const canOptimize = !!rules.hasPromptExtend;
    const isGptImageFamily = currentModel === 'GPT Image 2' || currentModel === 'GPT Image 2.5 Flare' || currentModel === 'GPT Image 2.5 Sunburst' || currentModel === 'GPT Image 2.6 Flare' || currentModel === 'GPT Image 2.6 Sunburst';
    const fallbackRatio = useMemo(
        () => (supportedRatios.includes('1:1') ? '1:1' : (supportedRatios[0] || '16:9')),
        [supportedRatios]
    );
    const [livePricingVersion, setLivePricingVersion] = useState(0);
    const [isRefreshingPrice, setIsRefreshingPrice] = useState(false);

    useEffect(() => {
        const handleLivePricingUpdate = () => setLivePricingVersion((v) => v + 1);
        window.addEventListener('livePricingUpdated', handleLivePricingUpdate);
        return () => window.removeEventListener('livePricingUpdated', handleLivePricingUpdate);
    }, []);

    const currentModelConfig = useMemo(
        () => getModelConfig(currentModel),
        [currentModel, configVersion]
    );

    useEffect(() => {
        if (!isSelectedAndStable || !showControls) return;
        const baseUrl = currentModelConfig?.baseUrl?.trim();
        const apiKey = currentModelConfig?.key?.trim();
        if (!baseUrl || !apiKey) return;
        void fetchLivePricingCatalog(baseUrl, apiKey, { capability: 'image' }).catch(() => undefined);
    }, [isSelectedAndStable, showControls, currentModelConfig?.baseUrl, currentModelConfig?.key]);

    const handleRefreshLivePrice = useCallback(async () => {
        const baseUrl = currentModelConfig?.baseUrl?.trim();
        const apiKey = currentModelConfig?.key?.trim();
        if (!baseUrl || !apiKey || isRefreshingPrice) return;
        setIsRefreshingPrice(true);
        try {
            await fetchLivePricingCatalog(baseUrl, apiKey, { capability: 'image', forceRefresh: true });
        } catch {
            // Keep static fallback price silently
        } finally {
            setIsRefreshingPrice(false);
        }
    }, [currentModelConfig?.baseUrl, currentModelConfig?.key, isRefreshingPrice]);

    const imagePriceEstimate = useMemo(
        () => {
            const targetModelId = String(currentModelConfig?.modelId || MODEL_REGISTRY[currentModel]?.id || '').trim();
            const liveItem = getCachedLiveModelPricing(
                currentModelConfig?.baseUrl || '',
                currentModelConfig?.key || '',
                targetModelId,
            );
            const liveEstimate = computeLivePriceEstimate(liveItem, {
                resolution: data.resolution || supportedResolutions[0] || '1k',
                quality: data.quality,
                count: data.count || 1,
                group: getCachedLiveCatalogGroup(
                    currentModelConfig?.baseUrl || '',
                    currentModelConfig?.key || '',
                    targetModelId,
                ),
            });
            if (liveEstimate) return liveEstimate;
            return getPublishedImagePriceEstimate(currentModel, data.count || 1);
        },
        [
            currentModel,
            currentModelConfig?.baseUrl,
            currentModelConfig?.key,
            currentModelConfig?.modelId,
            livePricingVersion,
            data.resolution,
            data.quality,
            data.count,
            supportedResolutions,
        ]
    );

    const {
        animateToRatio,
        isMorphingRatio,
        morphBadgeRatio,
        isBadgeVisible,
    } = useAnimatedRatioResize({
        x: data.x,
        y: data.y,
        width: data.width,
        height: data.height,
        applyUpdates: applyImmediateNodeUpdates,
    });

    const handleRatioChange = (ratio: string) => {
        animateToRatio(ratio);
    };

    const hasResult = !!data.imageSrc && !data.isLoading;
    const canCrop = !!(data.originalImageSrc || data.imageSrc) && !data.isLoading;
    
    // Auto-correct
    useEffect(() => { 
        if (data.aspectRatio && !supportedRatios.includes(data.aspectRatio)) applyImmediateNodeUpdates({ aspectRatio: fallbackRatio }); 
        if (data.resolution && !supportedResolutions.includes(data.resolution)) applyImmediateNodeUpdates({ resolution: supportedResolutions[0] });
        if (isGptImageFamily) {
            if (!data.quality || !qualityOptions.includes(data.quality)) {
                applyImmediateNodeUpdates({ quality: 'medium' });
            }
        } else if (data.quality) {
            applyImmediateNodeUpdates({ quality: undefined });
        }
    }, [data.model, data.aspectRatio, data.resolution, data.quality, applyImmediateNodeUpdates, supportedRatios, supportedResolutions, isGptImageFamily, qualityOptions, fallbackRatio]);

    const containerBg = isDark ? 'bg-[#18181B]' : 'bg-white';
    const containerBorder = selected ? 'border-lime-500 shadow-[0_0_0_1px_rgba(132,204,22,1)]' : (isDark ? 'border-zinc-800' : 'border-gray-200');
    const overlayToolbarBg = isDark ? 'bg-black/50 border-white/5 text-gray-400' : 'bg-white/50 border-black/5 text-gray-600';
    const outerShellBg = isDark ? 'bg-[#18181A] border-white/[0.09] shadow-[0_20px_60px_rgba(0,0,0,0.72)]' : 'bg-[#F5F5F7] border-gray-200/90 shadow-[0_20px_50px_rgba(0,0,0,0.14)]';
    const innerComposerBg = isDark ? 'bg-[#222225] border-white/[0.05]' : 'bg-white border-gray-200/80';
    const dividerColor = isDark ? 'bg-white/[0.10]' : 'bg-gray-200';
    const emptyStateIconColor = isDark ? 'bg-zinc-900/50 border-zinc-800 text-zinc-600' : 'bg-gray-100 border-gray-200 text-gray-400';
    const emptyStateTextColor = isDark ? 'text-zinc-600' : 'text-gray-400';

    return (
      <>
        <div className="absolute bottom-full left-0 w-full mb-2 flex items-center justify-between pointer-events-auto" onMouseDown={(e) => e.stopPropagation()} data-interactive="true">
           <div className="flex items-center gap-2 pl-1"><LocalEditableTitle title={data.title} onUpdate={(t) => updateData(data.id, { title: t })} isDark={isDark} /></div>
           <div className={`flex gap-1 backdrop-blur-md rounded-lg p-1 border ${overlayToolbarBg}`} onMouseDown={(e) => e.stopPropagation()} data-interactive="true">
               <button title="Crop" className={`p-1 rounded transition-colors ${!canCrop ? (isDark ? 'text-zinc-600 cursor-not-allowed' : 'text-gray-300 cursor-not-allowed') : (isDark ? 'hover:bg-zinc-800 hover:text-white' : 'hover:bg-gray-200 hover:text-black')}`} onClick={(e) => { e.stopPropagation(); if (canCrop) onCrop?.(data.id); }} onTouchEnd={(e) => { e.preventDefault(); e.stopPropagation(); if (canCrop) onCrop?.(data.id); }} disabled={!canCrop} data-interactive="true"><Icons.Crop size={12} /></button>
               <button title="Maximize" className={`p-1 rounded transition-colors ${isDark ? 'hover:bg-zinc-800 hover:text-white' : 'hover:bg-gray-200 hover:text-black'}`} onClick={(e) => { e.stopPropagation(); onMaximize?.(data.id); }} onTouchEnd={(e) => { e.preventDefault(); e.stopPropagation(); onMaximize?.(data.id); }} data-interactive="true"><Icons.Maximize2 size={12} /></button>
               <button title="Download" className={`p-1 rounded transition-colors ${isDark ? 'hover:bg-zinc-800 hover:text-white' : 'hover:bg-gray-200 hover:text-black'}`} onClick={(e) => { e.stopPropagation(); onDownload?.(data.id); }} onTouchEnd={(e) => { e.preventDefault(); e.stopPropagation(); onDownload?.(data.id); }} data-interactive="true"><Icons.Download size={12} /></button>
               <button title="Delete" className={`p-1 rounded transition-colors text-red-400 xl:hidden ${isDark ? 'hover:bg-zinc-800' : 'hover:bg-gray-200'}`} onClick={(e) => { e.stopPropagation(); onDelete?.(data.id); }} onTouchEnd={(e) => { e.preventDefault(); e.stopPropagation(); onDelete?.(data.id); }} data-interactive="true"><Icons.Trash2 size={12} /></button>
           </div>
        </div>
        
        <div className={`w-full h-full relative rounded-xl border ${containerBorder} ${containerBg} ${data.isStackOpen ? 'overflow-visible' : 'overflow-hidden'} shadow-lg group transition-colors duration-200`}>
             {hasResult ? (
                 <LocalMediaStack data={data} updateData={updateData} currentSrc={data.imageSrc} onMaximize={onMaximize} isDark={isDark} selected={selected} />
             ) : (
                 <div className={`w-full h-full flex flex-col items-center justify-center ${emptyStateTextColor}`}>
                     <div className={`w-12 h-12 rounded-full flex items-center justify-center mb-3 border ${emptyStateIconColor}`}><Icons.Image size={20} className="opacity-50"/></div>
                     <span className="text-[10px] uppercase tracking-wider font-bold opacity-40">TEXT TO IMAGE</span>
                 </div>
             )}
             <RatioMorphOverlay ratio={morphBadgeRatio} isMorphing={isMorphingRatio} isVisible={isBadgeVisible} isDark={isDark} />
             {data.isLoading && <LoadingOverlay />}
        </div>

        {isSelectedAndStable && showControls && (
            <div className="absolute top-full left-1/2 -translate-x-1/2 max-w-[calc(100vw-24px)] pt-4 z-[70] pointer-events-auto" style={{ width: Math.max(data.width, 933) }} onMouseDown={(e) => { if (e.button !== 1) e.stopPropagation(); }} onTouchStart={(e) => e.stopPropagation()} data-interactive="true">
                 <div className={`${outerShellBg} rounded-[22px] p-1.5 flex flex-col gap-1.5 border`}>
                      <ReferenceInputStrip
                          inputs={inputs}
                          ready={deferredInputs}
                          isDark={isDark}
                          onSelectInput={(_index, tokenText) => inputRef.current?.insertText(tokenText)}
                          onRemoveInput={onRemoveInput}
                          onAddInput={onOpenAssetPicker ? () => onOpenAssetPicker(data.id) : undefined}
                      />

                      <div className={`${innerComposerBg} rounded-[17px] border flex flex-col overflow-visible`} data-interactive="true">
                          <RichPromptEditor
                              ref={inputRef}
                              value={promptDraft}
                              onChange={handlePromptChange}
                              onBlur={(value) => commitPromptToNode(value)}
                              isDark={isDark}
                              placeholder="描述任何你想要生成的画面，输入 @ 或点击上方素材可插入引用..."
                              expandTitle="编辑图像提示词"
                              inputs={inputs}
                          />
                          
                          <div className="px-4 pt-5 pb-2 flex items-center justify-between gap-3">
                              <div className="flex items-center gap-1.5 min-w-0">
                                  <ModelPickerPopover
                                      category="IMAGE"
                                      models={imageModels}
                                      value={data.model || 'BananaPro'}
                                      onChange={(val) => applyImmediateNodeUpdates({ model: val })}
                                      isOpen={activeDropdown === 'model'}
                                      onToggle={() => setActiveDropdown(activeDropdown === 'model' ? null : 'model')}
                                      onClose={() => setActiveDropdown(null)}
                                      isDark={isDark}
                                      configStatusMap={configStatusMap}
                                  />
                                  <div className={`w-px h-5 shrink-0 ${dividerColor}`} />
                                  <ImageParamsPopover
                                      aspectRatio={data.aspectRatio || fallbackRatio}
                                      supportedRatios={supportedRatios}
                                      onRatioChange={handleRatioChange}
                                      resolution={data.resolution || supportedResolutions[0] || '1k'}
                                      supportedResolutions={supportedResolutions}
                                      onResolutionChange={(val) => applyImmediateNodeUpdates({ resolution: val })}
                                      quality={data.quality || 'medium'}
                                      qualityOptions={isGptImageFamily ? qualityOptions : []}
                                      onQualityChange={(val) => applyImmediateNodeUpdates({ quality: val })}
                                      isOpen={activeDropdown === 'params'}
                                      onToggle={() => setActiveDropdown(activeDropdown === 'params' ? null : 'params')}
                                      onClose={() => setActiveDropdown(null)}
                                      isDark={isDark}
                                  />
                              </div>

                              <div className="flex items-center gap-1.5 shrink-0" data-interactive="true">
                                  <span
                                      title={`当前输入字数：${promptDraft.length} 字`}
                                      className={`h-11 px-2 flex items-center text-[13px] font-medium tabular-nums select-none whitespace-nowrap shrink-0 ${
                                          isDark ? 'text-zinc-500' : 'text-gray-400'
                                      }`}
                                  >
                                      {promptDraft.length} 字
                                  </span>
                                  <div className={`w-px h-4 shrink-0 ${dividerColor}`} />
                                  <BatchCountPopover
                                      count={data.count || 1}
                                      onChange={(val) => applyImmediateNodeUpdates({ count: val })}
                                      isOpen={activeDropdown === 'count'}
                                      onToggle={() => setActiveDropdown(activeDropdown === 'count' ? null : 'count')}
                                      onClose={() => setActiveDropdown(null)}
                                      isDark={isDark}
                                  />
                                  {canOptimize && (
                                      <button
                                          type="button"
                                          className={`h-11 w-11 rounded-xl flex items-center justify-center transition-colors ${
                                              data.promptOptimize
                                                  ? (isDark ? 'text-lime-400 bg-lime-500/15' : 'text-lime-600 bg-lime-50')
                                                  : (isDark ? 'text-zinc-400 hover:text-zinc-200 hover:bg-white/[0.06]' : 'text-gray-400 hover:text-gray-700 hover:bg-black/[0.05]')
                                          }`}
                                          onClick={() => applyImmediateNodeUpdates({ promptOptimize: !data.promptOptimize })}
                                          onTouchEnd={(e) => {
                                              e.preventDefault();
                                              e.stopPropagation();
                                              applyImmediateNodeUpdates({ promptOptimize: !data.promptOptimize });
                                          }}
                                          title={`Prompt Optimization: ${data.promptOptimize ? 'ON' : 'OFF'}`}
                                          data-interactive="true"
                                      >
                                          <Icons.Sparkles size={18} fill={data.promptOptimize ? "currentColor" : "none"} />
                                      </button>
                                  )}
                                  {imagePriceEstimate && (
                                      <button
                                          type="button"
                                          onClick={() => void handleRefreshLivePrice()}
                                          title={imagePriceEstimate.tooltip}
                                          data-interactive="true"
                                          className={`h-11 px-3 rounded-full border flex items-center gap-1.5 text-[13px] font-semibold tabular-nums select-none shrink-0 transition-colors ${
                                              isDark
                                                  ? 'bg-white/[0.04] hover:bg-white/[0.08] border-white/[0.08] text-zinc-200'
                                                  : 'bg-lime-50/90 hover:bg-lime-100 border-lime-200/90 text-zinc-800'
                                          }`}
                                      >
                                          {isRefreshingPrice ? (
                                              <Icons.Loader2 size={12} className="animate-spin opacity-75" />
                                          ) : (
                                              'isLive' in imagePriceEstimate && imagePriceEstimate.isLive && (
                                                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0" />
                                              )
                                          )}
                                          <span className={isDark ? 'text-lime-400' : 'text-lime-700'}>{imagePriceEstimate.displayText}</span>
                                      </button>
                                  )}
                                  <button 
                                      onClick={(e) => { 
                                          // 防止 iOS 上 onClick 和 onTouchEnd 双重触发
                                          if ((e as any).nativeEvent?.pointerType === 'touch') return;
                                          triggerGenerate();
                                      }} 
                                      onTouchEnd={(e) => { 
                                          e.preventDefault(); 
                                          e.stopPropagation(); 
                                          triggerGenerate();
                                      }} 
                                      className={`relative h-11 pl-5 pr-[5px] text-[15px] font-semibold leading-none rounded-full flex items-center justify-center gap-3 transition-all whitespace-nowrap border ${
                                          data.isLoading || !isConfigured
                                              ? (isDark ? 'opacity-50 cursor-not-allowed bg-[#2B2B30] border-white/[0.08] text-zinc-300' : 'opacity-60 cursor-not-allowed bg-gray-100 border-gray-200 text-gray-400')
                                              : (isDark ? 'bg-[#323237] hover:bg-[#3C3C43] border-white/[0.12] text-white shadow-lg' : 'bg-lime-500 hover:bg-lime-400 border-lime-600/20 text-zinc-950 shadow-[0_6px_16px_rgba(132,204,22,0.28)]')
                                      }`} 
                                      disabled={data.isLoading || !isConfigured} 
                                      title={!isConfigured ? 'Configure API Key in Settings' : '生成图片'} 
                                      data-interactive="true"
                                  >
                                      <span className="leading-none">{data.isLoading ? '生成中' : '生成'}</span>
                                      <span className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 ${
                                          data.isLoading || !isConfigured
                                              ? (isDark ? 'bg-zinc-600 text-zinc-200' : 'bg-gray-200 text-gray-400')
                                              : (isDark ? 'bg-white text-zinc-900' : 'bg-white text-lime-700 shadow-sm')
                                      }`}>
                                          {data.isLoading ? <Icons.Loader2 className="animate-spin" size={16} /> : <Icons.ArrowUp size={17} strokeWidth={2.5} />}
                                      </span>
                                  </button>
                              </div>
                          </div>
                      </div>
                 </div>
            </div>
        )}
      </>
    );
};
