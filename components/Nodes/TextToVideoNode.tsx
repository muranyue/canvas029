
import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { NodeData, NodeInputMedia } from '../../types';
import { Icons } from '../Icons';
import { getModelConfig, MODEL_REGISTRY } from '../../services/geminiService';
import { VIDEO_HANDLERS } from '../../services/mode/video/configurations';
import { getVideoConstraints, getAutoCorrectedVideoSettings } from '../../services/mode/video/rules';
import { getPublishedVideoPriceEstimate, probeReferenceVideoTotalSeconds } from '../../services/mode/video/pricing';
import {
    computeLivePriceEstimate,
    fetchLivePricingCatalog,
    getCachedLiveCatalogGroup,
    getCachedLiveModelPricing,
    resolveEffectivePricingModelId,
} from '../../services/mode/livePricing';
import { HAPPYWAN_MO_MODEL_ID, resolveHappyWanEffectiveModelId } from '../../services/mode/video/happywan';
import { LocalEditableTitle, LocalMediaStack, LoadingOverlay } from './Shared/LocalNodeComponents';
import { ModelPickerPopover } from './Shared/ModelPickerPopover';
import { VideoParamsPopover, BatchCountPopover, ReferenceInputStrip } from './Shared/NodeParamPopover';
import { RichPromptEditor, type RichPromptEditorHandle } from './Shared/RichPromptEditor';
import { useAnimatedRatioResize, RatioMorphOverlay } from './Shared/useAnimatedRatioResize';

const videoToolbarItems = [
    { id: 'plot', label: 'Plot', icon: Icons.BookOpen },
    { id: 'start_end', label: 'Start/End', icon: Icons.ArrowRightLeft },
    { id: 'all_reference', label: 'All Ref', icon: Icons.Layers },
    { id: 'region', label: 'Region', icon: Icons.Scan },
    { id: 'camera', label: 'Camera', icon: Icons.Camera }
];

const videoActionItems = [
    { id: 'clip', label: '剪辑', icon: Icons.Scissors },
    { id: 'capture_frame', label: '截帧', icon: Icons.Aperture }
];

const GROK_MODEL_SET = new Set(['Grok video 3', 'Grok Video']);

const toGrokVideoSize = (value?: string): string => {
    const normalized = String(value || '').trim().toLowerCase();
    return normalized === '1080p' ? '1080P' : '720P';
};

const normalizePromptInput = (value: string): string =>
    String(value || '')
        .replace(/\u200B/g, '')
        .replace(/\u00A0/g, ' ');

interface TextToVideoNodeProps {
  data: NodeData;
  updateData: (id: string, updates: Partial<NodeData>) => void;
  onGenerate: (id: string, overrides?: Partial<NodeData>) => void;
  selected?: boolean;
  showControls?: boolean;
  inputs?: NodeInputMedia[];
  onRemoveInput?: (connectionId: string) => void;
  onOpenAssetPicker?: (nodeId: string) => void;
  onMaximize?: (id: string, media?: { url: string; type: 'image' | 'video' }) => void;
  onDownload?: (id: string) => void;
  onDelete?: (id: string) => void;
  onToolbarAction?: (nodeId: string, action: string) => void;
  isDark?: boolean;
  isSelecting?: boolean;
}

export const TextToVideoNode: React.FC<TextToVideoNodeProps> = ({
    data, updateData, onGenerate, selected, showControls, inputs = [], onRemoveInput, onOpenAssetPicker, onMaximize, onDownload, onDelete, onToolbarAction, isDark = true, isSelecting
}) => {
    const [activeDropdown, setActiveDropdown] = useState<string | null>(null);
    const [deferredInputs, setDeferredInputs] = useState(false);
    const [progress, setProgress] = useState(0);
    const [isConfigured, setIsConfigured] = useState(true);
    const [videoModels, setVideoModels] = useState<string[]>([]);
    const [configStatusMap, setConfigStatusMap] = useState<Record<string, boolean>>({});
    const [configVersion, setConfigVersion] = useState(0);
    const [refVideoTotalSeconds, setRefVideoTotalSeconds] = useState<number | null>(null);
    const [promptDraft, setPromptDraft] = useState(() => normalizePromptInput(data.prompt || ''));
    
    const inputRef = useRef<RichPromptEditorHandle>(null);
    const promptDraftRef = useRef(promptDraft);
    const latestGenerationConfigRef = useRef<Partial<NodeData>>({
        prompt: data.prompt,
        model: data.model,
        aspectRatio: data.aspectRatio,
        resolution: data.resolution,
        size: data.size,
        duration: data.duration,
        count: data.count,
        promptOptimize: data.promptOptimize,
        activeToolbarItem: data.activeToolbarItem,
    });
    const isSelectedAndStable = selected && !isSelecting;

    const applyImmediateNodeUpdates = useCallback((updates: Partial<NodeData>) => {
        const nextModel = String(updates.model ?? latestGenerationConfigRef.current.model ?? data.model ?? '');
        const shouldTrackGrokSize = GROK_MODEL_SET.has(nextModel);
        const normalizedUpdates: Partial<NodeData> = { ...updates };

        if (shouldTrackGrokSize) {
            const nextResolution = String(
                updates.resolution ??
                latestGenerationConfigRef.current.resolution ??
                data.resolution ??
                '720p'
            );
            normalizedUpdates.size = toGrokVideoSize(nextResolution);
        }

        latestGenerationConfigRef.current = { ...latestGenerationConfigRef.current, ...normalizedUpdates };
        updateData(data.id, normalizedUpdates);
    }, [data.id, data.model, data.resolution, updateData]);

    const checkConfig = useCallback(() => {
        const mName = data.model || 'SD 2.5';
        const cfg = getModelConfig(mName);
        setIsConfigured(!!cfg.key);

        const statusMap: Record<string, boolean> = {};
        Object.keys(MODEL_REGISTRY).forEach((k) => {
            if (MODEL_REGISTRY[k].category === 'VIDEO') {
                statusMap[k] = !!getModelConfig(k).key;
            }
        });
        setConfigStatusMap(statusMap);
        setConfigVersion((prev) => prev + 1);
    }, [data.model]);

    const updateModels = useCallback(() => {
        const models = Object.keys(MODEL_REGISTRY).filter(k => MODEL_REGISTRY[k].category === 'VIDEO');
        setVideoModels(models);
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
    useEffect(() => { let interval: any; if (data.isLoading) { setProgress(0); interval = setInterval(() => { setProgress(prev => (prev >= 95 ? 95 : prev + Math.max(0.5, (95 - prev) / 20))); }, 200); } else setProgress(0); return () => clearInterval(interval); }, [data.isLoading]);

    const commitPromptToNode = useCallback((nextPrompt?: string) => {
        const normalizedValue = normalizePromptInput(nextPrompt ?? inputRef.current?.getValue() ?? promptDraftRef.current);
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
            size: data.size,
            duration: data.duration,
            count: data.count,
            promptOptimize: data.promptOptimize,
            activeToolbarItem: data.activeToolbarItem,
        };
    }, [data.prompt, data.model, data.aspectRatio, data.resolution, data.size, data.duration, data.count, data.promptOptimize, data.activeToolbarItem]);

    useEffect(() => {
        if (!GROK_MODEL_SET.has(String(data.model || ''))) return;
        const expectedSize = toGrokVideoSize(data.resolution);
        if (data.size === expectedSize) return;
        latestGenerationConfigRef.current = { ...latestGenerationConfigRef.current, size: expectedSize };
        updateData(data.id, { size: expectedSize });
    }, [data.id, data.model, data.resolution, data.size, updateData]);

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

    const handlePromptChange = useCallback((value: string) => {
        const normalizedValue = normalizePromptInput(value);
        setPromptDraft(normalizedValue);
        promptDraftRef.current = normalizedValue;
    }, []);

    const triggerGenerate = useCallback(() => {
        if (data.isLoading || !isConfigured) return;
        const livePrompt = normalizePromptInput(inputRef.current?.getValue() ?? promptDraftRef.current);
        if (!livePrompt.trim()) {
            alert('Prompt is required.');
            return;
        }
        const committedPrompt = commitPromptToNode(livePrompt);
        const generationOverrides: Partial<NodeData> = {
            ...latestGenerationConfigRef.current,
            prompt: committedPrompt,
        };
        window.setTimeout(() => onGenerate(data.id, generationOverrides), 0);
    }, [commitPromptToNode, data.id, data.isLoading, isConfigured, onGenerate]);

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
    
    const insertImageToken = (index: number) => {
        const input = inputs[index];
        if (!input) return;
        
        // Calculate separate counts for images and videos
        let imageCount = 0;
        let videoCount = 0;
        let audioCount = 0;
        for (let i = 0; i <= index; i++) {
            if (inputs[i].isAudio) audioCount++;
            else if (inputs[i].isVideo) videoCount++;
            else imageCount++;
        }
        
        const token = input.isAudio ? `@audio ${audioCount}` : input.isVideo ? `@video ${videoCount}` : `@image ${imageCount}`;
        
        if (inputRef.current) {
            inputRef.current.insertText(token);
        } else {
            const nextPrompt = normalizePromptInput(`${promptDraftRef.current}${token}`);
            setPromptDraft(nextPrompt);
            promptDraftRef.current = nextPrompt;
            commitPromptToNode(nextPrompt);
        }
    };

    const visualInputCount = inputs.filter(input => !input.isAudio).length;
    const hasAudioOrVideoInput = inputs.some(input => input.isAudio || input.isVideo);
    const isStartEndDisabled = hasAudioOrVideoInput || visualInputCount > 2;
    useEffect(() => { if (data.activeToolbarItem === 'start_end' && isStartEndDisabled) updateData(data.id, { activeToolbarItem: undefined }); }, [data.id, data.activeToolbarItem, isStartEndDisabled, updateData]);
    useEffect(() => {
        if (!isSelectedAndStable || !showControls) {
            commitPromptToNode();
        }
    }, [commitPromptToNode, isSelectedAndStable, showControls]);

    const currentModel = data.model || 'SD 2.5';
    const handler = VIDEO_HANDLERS[currentModel] || VIDEO_HANDLERS['SD 2.5'];
    const rules = handler.rules;

    const resOptions = rules.resolutions || ['720p'];
    const durOptions = rules.durations || ['5s'];
    const ratioOptions = rules.ratios || ['16:9'];
    const canOptimize = !!rules.hasPromptExtend;

    // Constraints & Auto-Correction
    const constraints = getVideoConstraints(currentModel, data.resolution, data.duration, visualInputCount, hasAudioOrVideoInput);
    const displayResValue = (data.model?.includes('海螺') && (data.resolution === '720p' || data.resolution === '768p')) ? '768p' : data.resolution;

    const videoInputUrls = useMemo(
        () => inputs.filter((input) => input.isVideo && !!input.src).map((input) => input.src),
        [inputs]
    );
    const hasVideoInput = videoInputUrls.length > 0;
    const videoUrlsKey = videoInputUrls.join('|');

    const sd25PricingConfig = useMemo(
        () => (currentModel === 'SD 2.5' ? getModelConfig('SD 2.5') : null),
        [currentModel, configVersion]
    );
    const sd20PricingConfig = useMemo(
        () => (currentModel === 'SD 2.0' ? getModelConfig('SD 2.0') : null),
        [currentModel, configVersion]
    );
    const happyWanPricingConfig = useMemo(
        () => (currentModel === 'HappyWan' ? getModelConfig('HappyWan') : null),
        [currentModel, configVersion]
    );
    const effectiveHappyWanModelId = useMemo(
        () => (currentModel === 'HappyWan' ? resolveHappyWanEffectiveModelId(happyWanPricingConfig?.modelId, data.duration) : ''),
        [currentModel, happyWanPricingConfig?.modelId, data.duration]
    );

    useEffect(() => {
        if (currentModel !== 'HappyWan' || !hasVideoInput || effectiveHappyWanModelId === HAPPYWAN_MO_MODEL_ID) {
            setRefVideoTotalSeconds(null);
            return;
        }
        let cancelled = false;
        probeReferenceVideoTotalSeconds(videoInputUrls).then((totalSeconds) => {
            if (!cancelled) {
                setRefVideoTotalSeconds(totalSeconds);
            }
        });
        return () => {
            cancelled = true;
        };
    }, [currentModel, effectiveHappyWanModelId, hasVideoInput, videoUrlsKey]);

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
    const effectivePricingModelId = useMemo(
        () =>
            resolveEffectivePricingModelId(currentModel, currentModelConfig, {
                duration: data.duration,
                hasVideoInput,
            }),
        [currentModel, currentModelConfig, data.duration, hasVideoInput]
    );

    useEffect(() => {
        if (!isSelectedAndStable || !showControls) return;
        const baseUrl = currentModelConfig?.baseUrl?.trim();
        const apiKey = currentModelConfig?.key?.trim();
        if (!baseUrl || !apiKey) return;
        void fetchLivePricingCatalog(baseUrl, apiKey, { capability: 'video' }).catch(() => undefined);
    }, [isSelectedAndStable, showControls, currentModelConfig?.baseUrl, currentModelConfig?.key]);

    const handleRefreshLivePrice = useCallback(async () => {
        const baseUrl = currentModelConfig?.baseUrl?.trim();
        const apiKey = currentModelConfig?.key?.trim();
        if (!baseUrl || !apiKey || isRefreshingPrice) return;
        setIsRefreshingPrice(true);
        try {
            await fetchLivePricingCatalog(baseUrl, apiKey, { capability: 'video', forceRefresh: true });
        } catch {
            // Keep existing fallback price silently if provider does not support /v1/pricing
        } finally {
            setIsRefreshingPrice(false);
        }
    }, [currentModelConfig?.baseUrl, currentModelConfig?.key, isRefreshingPrice]);

    const priceEstimate = useMemo(
        () => {
            const liveItem = getCachedLiveModelPricing(
                currentModelConfig?.baseUrl || '',
                currentModelConfig?.key || '',
                effectivePricingModelId,
            );
            const liveEstimate = computeLivePriceEstimate(liveItem, {
                resolution: displayResValue || '720p',
                duration: data.duration,
                count: data.count || 1,
                hasVideoInput,
                totalRefVideoSeconds: refVideoTotalSeconds,
                group: getCachedLiveCatalogGroup(
                    currentModelConfig?.baseUrl || '',
                    currentModelConfig?.key || '',
                    effectivePricingModelId,
                ),
            });
            if (liveEstimate) return liveEstimate;

            return getPublishedVideoPriceEstimate({
                modelName: currentModel,
                resolution: displayResValue || '720p',
                duration: data.duration,
                count: data.count || 1,
                hasVideoInput,
                totalRefVideoSeconds: refVideoTotalSeconds,
                sd20ModelId: sd20PricingConfig?.modelId,
                sd25ModelId: sd25PricingConfig?.modelId,
                sd25FallbackEnabled: sd25PricingConfig?.fallbackEnabled,
                happyWanModelId: happyWanPricingConfig?.modelId,
            });
        },
        [
            currentModel,
            currentModelConfig?.baseUrl,
            currentModelConfig?.key,
            effectivePricingModelId,
            livePricingVersion,
            displayResValue,
            data.duration,
            data.count,
            hasVideoInput,
            refVideoTotalSeconds,
            happyWanPricingConfig,
            sd20PricingConfig,
            sd25PricingConfig,
        ]
    );

    useEffect(() => {
        let updates: Partial<NodeData> = {};
        if (data.model && !VIDEO_HANDLERS[data.model] && !MODEL_REGISTRY[data.model]) {
            updates.model = data.model === 'SD 2.0 Pro' ? 'SD 2.0' : 'SD 2.5';
        }
        const effectiveModel = updates.model || currentModel;
        const corrections = getAutoCorrectedVideoSettings(effectiveModel, data.resolution, data.duration, visualInputCount, hasAudioOrVideoInput);
        if (corrections.resolution) updates.resolution = corrections.resolution;
        if (corrections.duration) updates.duration = corrections.duration;

        // Basic validation
        if (!updates.resolution && data.resolution && !resOptions.includes(data.resolution)) updates.resolution = resOptions[0];
        if (!updates.duration && data.duration && !durOptions.includes(data.duration)) updates.duration = durOptions[0];
        if (data.aspectRatio && (!ratioOptions.includes(data.aspectRatio) || constraints.disabledRatios.includes(data.aspectRatio))) {
            updates.aspectRatio = ratioOptions.find((r) => !constraints.disabledRatios.includes(r)) || ratioOptions[0];
        }

        if (Object.keys(updates).length > 0) updateData(data.id, updates);
    }, [configVersion, constraints.disabledRatios, data.model, data.resolution, data.duration, data.aspectRatio, resOptions, durOptions, ratioOptions, currentModel, visualInputCount, hasAudioOrVideoInput, updateData, data.id]);

    const containerBg = isDark ? 'bg-[#18181B]' : 'bg-white';
    const containerBorder = selected ? 'border-lime-500 shadow-[0_0_0_1px_rgba(132,204,22,1)]' : (isDark ? 'border-zinc-800' : 'border-gray-200');
    const overlayToolbarBg = isDark ? 'bg-black/50 border-white/5 text-gray-400' : 'bg-white/50 border-black/5 text-gray-600';
    const outerShellBg = isDark ? 'bg-[#18181A] border-white/[0.09] shadow-[0_20px_60px_rgba(0,0,0,0.72)]' : 'bg-[#F5F5F7] border-gray-200/90 shadow-[0_20px_50px_rgba(0,0,0,0.14)]';
    const innerComposerBg = isDark ? 'bg-[#222225] border-white/[0.05]' : 'bg-white border-gray-200/80';
    const dividerColor = isDark ? 'bg-white/[0.10]' : 'bg-gray-200';
    const emptyStateIconColor = isDark ? 'bg-zinc-900/50 border-zinc-800 text-zinc-600' : 'bg-gray-100 border-gray-200 text-gray-400';
    const emptyStateTextColor = isDark ? 'text-zinc-600' : 'text-gray-400';
    const toolbarBg = isDark ? 'bg-[#1A1D21] border-zinc-700/80' : 'bg-white border-gray-200';
    const activeToolbarItemClass = isDark ? 'bg-zinc-800 text-lime-400 border-zinc-600' : 'bg-lime-50 text-lime-600 border-lime-100';
    const inactiveToolbarItemClass = isDark ? 'text-zinc-400 hover:text-gray-200 hover:bg-zinc-800/50' : 'text-gray-500 hover:text-gray-800 hover:bg-gray-50';
    const hasResult = !!data.videoSrc && !data.isLoading;
    
    // Check active special modes
    const isStartEndActive = data.activeToolbarItem === 'start_end';
    const isAllReferenceActive = data.activeToolbarItem === 'all_reference';

    return (
      <>
        {isSelectedAndStable && showControls && (
            <div className="absolute bottom-full left-0 w-full mb-12 flex items-center px-1 pointer-events-auto animate-in slide-in-from-bottom-2 fade-in duration-200" data-interactive="true">
               <div className={`flex items-center gap-1 border rounded-lg p-1 shadow-xl backdrop-blur-md whitespace-nowrap ${toolbarBg}`}>
                   {videoToolbarItems.map(item => {
                       const isDisabled = item.id === 'start_end' && isStartEndDisabled;
                       const itemBaseClass = `flex items-center gap-1.5 px-2 py-1 rounded-md transition-all border border-transparent`;
                       let itemStateClass = isDisabled ? (isDark ? 'text-zinc-600 cursor-not-allowed opacity-50' : 'text-gray-300 cursor-not-allowed opacity-50') : (data.activeToolbarItem === item.id ? activeToolbarItemClass + ' shadow-sm cursor-pointer' : inactiveToolbarItemClass + ' cursor-pointer');
                       return (
                           <div key={item.id} className={`${itemBaseClass} ${itemStateClass}`} onClick={(e) => { e.stopPropagation(); if (!isDisabled) onToolbarAction?.(data.id, item.id); }} onTouchEnd={(e) => { if (!isDisabled) { e.preventDefault(); e.stopPropagation(); onToolbarAction?.(data.id, item.id); } }} data-interactive="true">
                               <item.icon size={11} /><span className="text-[10px] font-bold">{item.label}</span>
                           </div>
                       );
                   })}
                   <div className={`w-px h-3.5 mx-0.5 ${isDark ? 'bg-zinc-700' : 'bg-gray-200'}`} />
                   {videoActionItems.map(item => {
                       const isDisabled = !hasResult;
                       const actionTitle = item.id === 'clip'
                           ? (hasResult ? '剪辑分段，输出为新视频节点' : '请先生成或导入视频')
                           : (hasResult ? '选取一帧画面，输出为图片节点' : '请先生成或导入视频');
                       const itemBaseClass = `flex items-center gap-1.5 px-2 py-1 rounded-md transition-all border border-transparent`;
                       const itemStateClass = isDisabled
                           ? (isDark ? 'text-zinc-600 cursor-not-allowed opacity-50' : 'text-gray-300 cursor-not-allowed opacity-50')
                           : `${inactiveToolbarItemClass} cursor-pointer`;
                       return (
                           <div
                               key={item.id}
                               title={actionTitle}
                               className={`${itemBaseClass} ${itemStateClass}`}
                               onClick={(e) => { e.stopPropagation(); if (!isDisabled) onToolbarAction?.(data.id, item.id); }}
                               onTouchEnd={(e) => { if (!isDisabled) { e.preventDefault(); e.stopPropagation(); onToolbarAction?.(data.id, item.id); } }}
                               data-interactive="true"
                           >
                               <item.icon size={11} /><span className="text-[10px] font-bold whitespace-nowrap">{item.label}</span>
                           </div>
                       );
                   })}
               </div>
            </div>
        )}
        <div className="absolute bottom-full left-0 w-full mb-2 flex items-center justify-between pointer-events-auto" onMouseDown={(e) => e.stopPropagation()} data-interactive="true">
           <div className="flex items-center gap-2 pl-1"><LocalEditableTitle title={data.title} onUpdate={(t) => updateData(data.id, { title: t })} isDark={isDark} /></div>
           <div className={`flex gap-1 backdrop-blur-md rounded-lg p-1 border ${overlayToolbarBg}`} onMouseDown={(e) => e.stopPropagation()} data-interactive="true">
               <button title="Maximize" className={`p-1 rounded transition-colors ${isDark ? 'hover:bg-zinc-800 hover:text-white' : 'hover:bg-gray-200 hover:text-black'}`} onClick={(e) => { e.stopPropagation(); onMaximize?.(data.id); }} onTouchEnd={(e) => { e.preventDefault(); e.stopPropagation(); onMaximize?.(data.id); }} data-interactive="true"><Icons.Maximize2 size={12} /></button>
               <button title="Download" className={`p-1 rounded transition-colors ${isDark ? 'hover:bg-zinc-800 hover:text-white' : 'hover:bg-gray-200 hover:text-black'}`} onClick={(e) => { e.stopPropagation(); onDownload?.(data.id); }} onTouchEnd={(e) => { e.preventDefault(); e.stopPropagation(); onDownload?.(data.id); }} data-interactive="true"><Icons.Download size={12} /></button>
               <button title="Delete" className={`p-1 rounded transition-colors text-red-400 xl:hidden ${isDark ? 'hover:bg-zinc-800' : 'hover:bg-gray-200'}`} onClick={(e) => { e.stopPropagation(); onDelete?.(data.id); }} onTouchEnd={(e) => { e.preventDefault(); e.stopPropagation(); onDelete?.(data.id); }} data-interactive="true"><Icons.Trash2 size={12} /></button>
           </div>
        </div>
        
        <div className={`w-full h-full relative rounded-xl border ${containerBorder} ${containerBg} ${data.isStackOpen ? 'overflow-visible' : 'overflow-hidden'} shadow-lg group`}>
            {hasResult ? (
                 <LocalMediaStack data={data} updateData={updateData} currentSrc={data.videoSrc} onMaximize={onMaximize} isDark={isDark} selected={selected} />
            ) : (
                <div className={`w-full h-full flex flex-col items-center justify-center ${emptyStateTextColor}`}>
                    <div className={`w-12 h-12 rounded-full flex items-center justify-center mb-3 border ${emptyStateIconColor}`}><Icons.Film size={20} className="opacity-50"/></div>
                    <span className="text-[10px] uppercase tracking-wider font-bold opacity-40">TEXT TO VIDEO</span>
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
                      onSelectInput={(index) => insertImageToken(index)}
                      onRemoveInput={onRemoveInput}
                      onAddInput={onOpenAssetPicker ? () => onOpenAssetPicker(data.id) : undefined}
                      modeBadge={
                          isStartEndActive ? (
                              <span className="px-3 py-1.5 rounded-lg bg-orange-500/15 border border-orange-500/30 text-orange-400 text-[12px] font-semibold shrink-0">
                                  首尾帧模式 · 需 2 张图片
                              </span>
                          ) : isAllReferenceActive ? (
                              <span className="px-3 py-1.5 rounded-lg bg-lime-500/15 border border-lime-500/30 text-lime-400 text-[12px] font-semibold shrink-0">
                                  全能参考 · @ 引用素材
                              </span>
                          ) : undefined
                      }
                  />

                  <div className={`${innerComposerBg} rounded-[17px] border flex flex-col overflow-visible`} data-interactive="true">
                      <RichPromptEditor
                          ref={inputRef}
                          value={promptDraft}
                          onChange={handlePromptChange}
                          onBlur={(value) => commitPromptToNode(value)}
                          isDark={isDark}
                          placeholder="描述视频画面内容，输入 @ 或点击上方素材可插入引用..."
                          expandTitle="编辑视频提示词"
                          inputs={inputs}
                      />

                      <div className="px-4 pt-5 pb-2 flex items-center justify-between gap-3">
                           <div className="flex items-center gap-1.5 min-w-0">
                               <ModelPickerPopover
                                   category="VIDEO"
                                   models={videoModels}
                                   value={data.model || 'SD 2.5'}
                                   onChange={(val) => applyImmediateNodeUpdates({ model: val })}
                                   isOpen={activeDropdown === 'model'}
                                   onToggle={() => setActiveDropdown(activeDropdown === 'model' ? null : 'model')}
                                   onClose={() => setActiveDropdown(null)}
                                   isDark={isDark}
                                   configStatusMap={configStatusMap}
                               />
                               <div className={`w-px h-5 shrink-0 ${dividerColor}`} />
                               <VideoParamsPopover
                                   aspectRatio={data.aspectRatio || '16:9'}
                                   ratioOptions={ratioOptions}
                                   disabledRatios={constraints.disabledRatios}
                                   onRatioChange={handleRatioChange}
                                   duration={data.duration || '5s'}
                                   durOptions={durOptions}
                                   disabledDurations={constraints.disabledDurations}
                                   onDurationChange={(val) => applyImmediateNodeUpdates({ duration: val })}
                                   resolution={displayResValue || '720p'}
                                   resOptions={resOptions}
                                   disabledRes={constraints.disabledRes}
                                   onResolutionChange={(val) => applyImmediateNodeUpdates({ resolution: val })}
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
                               {priceEstimate && (
                                   <button
                                       type="button"
                                       onClick={() => void handleRefreshLivePrice()}
                                       title={priceEstimate.tooltip}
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
                                           'isLive' in priceEstimate && priceEstimate.isLive && (
                                               <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0" />
                                           )
                                       )}
                                       <span className={isDark ? 'text-lime-400' : 'text-lime-700'}>{priceEstimate.displayText}</span>
                                   </button>
                               )}
                               <button 
                                   onClick={(e) => { 
                                       // Prevent duplicate trigger from click + touchend on iOS.
                                       if ((e as any).nativeEvent?.pointerType === 'touch') return;
                                       triggerGenerate();
                                   }} 
                                   onTouchEnd={(e) => { 
                                       e.preventDefault(); 
                                       e.stopPropagation(); 
                                       triggerGenerate();
                                   }} 
                                   className={`relative h-11 pl-5 pr-[5px] text-[15px] font-semibold leading-none rounded-full flex items-center justify-center gap-3 transition-all overflow-hidden border ${
                                       data.isLoading || !isConfigured
                                           ? (isDark ? 'opacity-50 cursor-not-allowed bg-[#2B2B30] border-white/[0.08] text-zinc-300' : 'opacity-60 cursor-not-allowed bg-gray-100 border-gray-200 text-gray-400')
                                           : (isDark ? 'bg-[#323237] hover:bg-[#3C3C43] border-white/[0.12] text-white shadow-lg' : 'bg-lime-500 hover:bg-lime-400 border-lime-600/20 text-zinc-950 shadow-[0_6px_16px_rgba(132,204,22,0.28)]')
                                   }`} 
                                   disabled={data.isLoading || !isConfigured} 
                                   title={!isConfigured ? 'Configure API Key in Settings' : '生成视频'} 
                                   data-interactive="true"
                               >
                                  {data.isLoading && <div className="absolute left-0 top-0 h-full bg-lime-500/25 z-0 transition-all duration-300 ease-linear" style={{ width: `${progress}%` }}><div className="absolute inset-0 bg-gradient-to-r from-transparent via-white/15 to-transparent w-[200%] animate-[shimmer_2s_infinite]"></div></div>}
                                  <span className="relative z-10 leading-none tabular-nums">{data.isLoading ? `${Math.floor(progress)}%` : '生成'}</span>
                                  <span className={`relative z-10 w-8 h-8 rounded-full flex items-center justify-center shrink-0 ${
                                      data.isLoading || !isConfigured
                                          ? (isDark ? 'bg-zinc-600 text-zinc-200' : 'bg-gray-200 text-gray-400')
                                          : (isDark ? 'bg-white text-zinc-900' : 'bg-white text-lime-700 shadow-sm')
                                  }`}>
                                      {data.isLoading ? <Icons.Loader2 size={16} className="animate-spin" /> : <Icons.ArrowUp size={17} strokeWidth={2.5} />}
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
