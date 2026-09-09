
import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { NodeData, NodeInputMedia } from '../../types';
import { Icons } from '../Icons';
import { getModelConfig, MODEL_REGISTRY } from '../../services/geminiService';
import { IMAGE_HANDLERS } from '../../services/mode/image/configurations';
import { LocalEditableTitle, LocalCustomDropdown, LocalInputThumbnails, LocalMediaStack, LoadingOverlay } from './Shared/LocalNodeComponents';

export interface PromptInputHandle {
    insertText: (text: string) => void;
}

const normalizePromptInput = (value: string): string =>
    String(value || '')
        .replace(/\u200B/g, '')
        .replace(/\u00A0/g, ' ');

const GPT_IMAGE_MODEL_GROUP = {
    label: 'GPT Image',
    items: ['GPT Image 2', 'GPT Image 2.5 Flare', 'GPT Image 2.5 Sunburst'],
};

// 使用纯 Selection/Range API 的 ContentEditablePromptInput - 不依赖 execCommand
const ContentEditablePromptInput = React.forwardRef<PromptInputHandle, {
    value: string;
    onChange: (val: string) => void;
    onBlur?: () => void;
    placeholder?: string;
    isDark: boolean;
}>(({ value, onChange, onBlur, placeholder, isDark }, ref) => {
    const divRef = useRef<HTMLDivElement>(null);
    const isComposingRef = useRef(false);
    const isFocusingRef = useRef(false);
    const [showPlaceholder, setShowPlaceholder] = useState(true);
    const [draftValue, setDraftValue] = useState(() => normalizePromptInput(value));
    const draftValueRef = useRef(draftValue);

    const createChipHtml = (text: string) => {
        return `<span class="inline-flex items-center justify-center h-5 px-1.5 mx-0.5 my-0.5 rounded-md bg-purple-500/20 text-purple-400 border border-purple-500/30 font-bold text-[10px] align-middle select-none chip transform translate-y-[-1px]" contenteditable="false" data-value="${text}">${text}</span>\u200B`;
    };

    useEffect(() => {
        draftValueRef.current = draftValue;
        setShowPlaceholder(!draftValue || draftValue.trim().length === 0);
    }, [draftValue]);

    // 纯 Selection/Range API 插入文本
    const insertAtCursor = (content: string, isHtml: boolean) => {
        const div = divRef.current;
        if (!div) return;
        
        const sel = window.getSelection();
        if (!sel) return;
        
        // 确保有选区
        let range: Range;
        if (sel.rangeCount > 0) {
            range = sel.getRangeAt(0);
            // 确保选区在当前 div 内
            if (!div.contains(range.commonAncestorContainer)) {
                range = document.createRange();
                range.selectNodeContents(div);
                range.collapse(false);
            }
        } else {
            range = document.createRange();
            range.selectNodeContents(div);
            range.collapse(false);
        }
        
        range.deleteContents();
        
        if (isHtml) {
            const temp = document.createElement('div');
            temp.innerHTML = content;
            const frag = document.createDocumentFragment();
            let lastNode: Node | null = null;
            while (temp.firstChild) {
                lastNode = temp.firstChild;
                frag.appendChild(temp.firstChild);
            }
            range.insertNode(frag);
            if (lastNode) {
                range.setStartAfter(lastNode);
                range.setEndAfter(lastNode);
            }
        } else {
            const textNode = document.createTextNode(content);
            range.insertNode(textNode);
            range.setStartAfter(textNode);
            range.setEndAfter(textNode);
        }
        
        sel.removeAllRanges();
        sel.addRange(range);
        
        // 触发 input 事件更新 value
        const newText = getPlainText(div);
        setDraftValue(newText);
        onChange(newText);
    };

    React.useImperativeHandle(ref, () => ({
        insertText: (text: string) => {
            if (divRef.current) {
                divRef.current.focus();
                // 使用 setTimeout 确保 focus 生效
                setTimeout(() => {
                    if (text.startsWith('@')) {
                        insertAtCursor(createChipHtml(text), true);
                    } else {
                        insertAtCursor(text, false);
                    }
                }, 0);
            }
        }
    }));

    const parseTextToHtml = (text: string) => {
        if (!text) return '';
        const regex = /(@(?:image|video)\s+\d+)/gi;
        const escapeHtml = (str: string) => str.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

        return text.split(regex).map(part => {
            if (part.match(regex)) {
                return createChipHtml(part);
            }
            return escapeHtml(part);
        }).join('').replace(/\n/g, '<br>');
    };

    const getPlainText = (node: Node): string => {
        let text = '';
        node.childNodes.forEach(child => {
            if (child.nodeType === Node.TEXT_NODE) {
                text += child.textContent?.replace(/\u00A0/g, ' ').replace(/\u200B/g, '') || '';
            } else if (child.nodeType === Node.ELEMENT_NODE) {
                const el = child as HTMLElement;
                if (el.classList.contains('chip')) {
                    text += el.dataset.value || '';
                } else if (el.tagName === 'BR') {
                    text += '\n';
                } else if (el.tagName === 'DIV') {
                    text += '\n' + getPlainText(el);
                } else {
                    text += getPlainText(el);
                }
            }
        });
        return text;
    };

    useEffect(() => {
        if (divRef.current && document.activeElement !== divRef.current) {
            const currentText = getPlainText(divRef.current);
            const normalizedValue = value.replace(/\s+/g, ' ');
            const normalizedCurrent = currentText.replace(/\s+/g, ' ');

            if (normalizedValue !== normalizedCurrent) {
                divRef.current.innerHTML = parseTextToHtml(value);
            }
        }
        // 同步更新 placeholder 状态
        setShowPlaceholder(!value || value.trim().length === 0);
    }, [value]);

    const updatePlaceholderVisibility = useCallback(() => {
        if (divRef.current) {
            const text = getPlainText(divRef.current).trim();
            setShowPlaceholder(text.length === 0);
        }
    }, []);

    const handleInput = (e: React.FormEvent<HTMLDivElement>) => {
        if (isComposingRef.current) return;
        const newText = getPlainText(e.currentTarget);
        onChange(newText);
        updatePlaceholderVisibility();
    };

    const handlePaste = (e: React.ClipboardEvent<HTMLDivElement>) => {
        e.preventDefault();
        const text = e.clipboardData.getData('text/plain');
        insertAtCursor(text, false);
    };

    const handleKeyDown = (e: React.KeyboardEvent) => {
        e.stopPropagation();
        
        // iOS 删除胶囊体时的光标修复
        if (e.key === 'Backspace' || e.key === 'Delete') {
            const sel = window.getSelection();
            if (sel && sel.rangeCount > 0) {
                const range = sel.getRangeAt(0);
                const container = range.startContainer;
                
                // 检查是否在胶囊体旁边
                if (container.nodeType === Node.TEXT_NODE && container.textContent === '\u200B') {
                    const prev = container.previousSibling as HTMLElement;
                    if (prev && prev.classList?.contains('chip')) {
                        e.preventDefault();
                        prev.parentNode?.removeChild(prev);
                        container.parentNode?.removeChild(container);
                        const newText = getPlainText(divRef.current!);
                        onChange(newText);
                        updatePlaceholderVisibility();
                        
                        // 延迟恢复光标到末尾
                        setTimeout(() => {
                            if (divRef.current) {
                                const newRange = document.createRange();
                                newRange.selectNodeContents(divRef.current);
                                newRange.collapse(false);
                                sel.removeAllRanges();
                                sel.addRange(newRange);
                            }
                        }, 0);
                        return;
                    }
                }
            }
            // 延迟更新 placeholder 状态
            setTimeout(updatePlaceholderVisibility, 0);
        }
    };

    const handleCompositionStart = () => {
        isComposingRef.current = true;
    };

    const handleCompositionEnd = (e: React.CompositionEvent<HTMLDivElement>) => {
        isComposingRef.current = false;
        const newText = getPlainText(e.currentTarget);
        onChange(newText);
    };

    // iOS 专用：防止键盘弹出后被收回
    const handleFocus = () => {
        isFocusingRef.current = true;
        setTimeout(() => {
            isFocusingRef.current = false;
        }, 300);
    };

    const handleBlur = () => {
        // 如果正在聚焦过程中，阻止 blur
        if (isFocusingRef.current) {
            divRef.current?.focus();
            return;
        }
        onBlur?.();
    };

    const containerBg = isDark ? 'bg-zinc-900/50' : 'bg-gray-50';
    const borderColor = isDark ? 'border-zinc-700 focus:border-zinc-600' : 'border-gray-200 focus:border-gray-300';
    const textColor = isDark ? 'text-zinc-200' : 'text-gray-900';

    return (
        <div
            className={`relative w-full min-h-[70px] group/input border rounded-xl overflow-hidden flex flex-col ${containerBg} ${borderColor}`}
            onWheel={(e) => e.stopPropagation()}
            onMouseDown={(e) => e.stopPropagation()}
            onTouchStart={(e) => {
                e.stopPropagation();
            }}
            data-interactive="true"
        >
            <div
                ref={divRef}
                className={`w-full flex-1 p-3 text-[10px] font-sans leading-relaxed outline-none overflow-y-auto max-h-[100px] ${textColor} relative z-10 ${isDark ? 'node-scroll-dark' : 'node-scroll'} editable-input ${isDark ? 'editable-input-dark' : 'editable-input-light'}`}
                contentEditable
                onInput={handleInput}
                onCompositionStart={handleCompositionStart}
                onCompositionEnd={handleCompositionEnd}
                onKeyDown={handleKeyDown}
                onPaste={handlePaste}
                onFocus={handleFocus}
                onBlur={handleBlur}
                onTouchEnd={(e) => {
                    e.stopPropagation();
                    // iOS: 延迟 focus 以避免键盘弹出后被收回
                    setTimeout(() => {
                        if (divRef.current && document.activeElement !== divRef.current) {
                            divRef.current.focus();
                        }
                    }, 10);
                }}
                suppressContentEditableWarning
                spellCheck={false}
                style={{ whiteSpace: 'pre-wrap', minHeight: '70px', cursor: 'text', WebkitUserSelect: 'text', userSelect: 'text' }}
            />
            {showPlaceholder && (
                <div className={`absolute top-3 left-3 pointer-events-none text-[10px] font-sans leading-relaxed ${isDark ? 'text-zinc-500' : 'text-gray-400'} z-0`}>
                    {placeholder}
                </div>
            )}
        </div>
    );
});
ContentEditablePromptInput.displayName = 'ContentEditablePromptInput';

interface TextToImageNodeProps {
  data: NodeData;
  updateData: (id: string, updates: Partial<NodeData>) => void;
  onGenerate: (id: string, overrides?: Partial<NodeData>) => void;
  selected?: boolean;
  showControls?: boolean;
  inputs?: NodeInputMedia[];
  onCrop?: (id: string) => void;
  onMaximize?: (id: string, media?: { url: string; type: 'image' | 'video' }) => void;
  onDownload?: (id: string) => void;
  onUploadToAssetLibrary?: (id: string) => void;
  onDelete?: (id: string) => void;
  isDark?: boolean;
  isSelecting?: boolean;
}

export const TextToImageNode: React.FC<TextToImageNodeProps> = ({
    data, updateData, onGenerate, selected, showControls, inputs = [], onCrop, onMaximize, onDownload, onUploadToAssetLibrary, onDelete, isDark = true, isSelecting
}) => {
    const [activeDropdown, setActiveDropdown] = useState<string | null>(null);
    const [deferredInputs, setDeferredInputs] = useState(false);
    const [isConfigured, setIsConfigured] = useState(true);
    const [imageModels, setImageModels] = useState<string[]>([]);
    const [promptDraft, setPromptDraft] = useState(() => normalizePromptInput(data.prompt || ''));
    const inputRef = useRef<PromptInputHandle>(null);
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
    }, [data.model]);

    const updateModels = useCallback(() => {
        const models = Object.keys(MODEL_REGISTRY).filter(k => MODEL_REGISTRY[k].category === 'IMAGE');
        setImageModels(models);
    }, []);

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
    const groupedImageModels = useMemo(() => {
        const gptImageModels = ['GPT Image 2', 'GPT Image 2.5 Flare', 'GPT Image 2.5 Sunburst'];
        const grouped = imageModels.filter(model => gptImageModels.includes(model));
        const otherModels = imageModels.filter(model => !gptImageModels.includes(model));
        return grouped.length > 0 ? [...otherModels, GPT_IMAGE_MODEL_GROUP] : imageModels;
    }, [imageModels]);
    const handler = IMAGE_HANDLERS[currentModel] || IMAGE_HANDLERS['BananaPro']; // Fallback rules
    const rules = handler.rules;
    const supportedResolutions = rules.resolutions || ['1k'];
    const supportedRatios = rules.ratios || ['1:1', '16:9'];
    const qualityOptions = rules.qualityOptions || [];
    const canOptimize = !!rules.hasPromptExtend;
    const isGptImageFamily = currentModel === 'GPT Image 2' || currentModel === 'GPT Image 2.5 Flare' || currentModel === 'GPT Image 2.5 Sunburst';

    const handleRatioChange = (ratio: string) => {
        const currentShort = Math.min(data.width, data.height);
        const baseSize = Math.max(currentShort, 400); // Preserve current scale, min 400px

        const [wStr, hStr] = ratio.split(':');
        const wR = parseFloat(wStr);
        const hR = parseFloat(hStr);
        const r = wR / hR;

        let newW, newH;
        if (r >= 1) {
            // Landscape or Square: Height is limiting factor
            newH = baseSize;
            newW = baseSize * r;
        } else {
            // Portrait: Width is limiting factor
            newW = baseSize;
            newH = baseSize / r;
        }
        applyImmediateNodeUpdates({ aspectRatio: ratio, width: Math.round(newW), height: Math.round(newH) });
    };

    const hasResult = !!data.imageSrc && !data.isLoading;
    const canCrop = !!(data.originalImageSrc || data.imageSrc) && !data.isLoading;
    const canUploadToAssetLibrary = !!(data.originalImageSrc || data.imageSrc);
    const isUploadingAsset = !!data.isUploadingAsset;
    
    // Auto-correct
    useEffect(() => { 
        if (data.aspectRatio && !supportedRatios.includes(data.aspectRatio)) applyImmediateNodeUpdates({ aspectRatio: '1:1' }); 
        if (data.resolution && !supportedResolutions.includes(data.resolution)) applyImmediateNodeUpdates({ resolution: supportedResolutions[0] });
        if (isGptImageFamily) {
            if (!data.quality || !qualityOptions.includes(data.quality)) {
                applyImmediateNodeUpdates({ quality: 'medium' });
            }
        } else if (data.quality) {
            applyImmediateNodeUpdates({ quality: undefined });
        }
    }, [data.model, data.aspectRatio, data.resolution, data.quality, applyImmediateNodeUpdates, supportedRatios, supportedResolutions, isGptImageFamily, qualityOptions]);

    const containerBg = isDark ? 'bg-[#18181B]' : 'bg-white';
    const containerBorder = selected ? 'border-cyan-500 shadow-[0_0_0_1px_rgba(6,182,212,1)]' : (isDark ? 'border-zinc-800' : 'border-gray-200');
    const overlayToolbarBg = isDark ? 'bg-black/50 border-white/5 text-gray-400' : 'bg-white/50 border-black/5 text-gray-600';
    const controlPanelBg = isDark ? 'bg-[#18181B] border-zinc-700/80' : 'bg-white border-gray-200';
    const inputBg = isDark ? 'bg-zinc-900/50 hover:bg-zinc-900 border-transparent focus:border-zinc-700/50 text-zinc-200 placeholder-zinc-600' : 'bg-gray-50 hover:bg-gray-100 border-gray-200 focus:border-gray-300 text-gray-900 placeholder-gray-400';
    const dividerColor = isDark ? 'bg-zinc-800' : 'bg-gray-200';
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
               <button title={isUploadingAsset ? "Uploading..." : "Upload Asset"} className={`p-1 rounded transition-colors ${(isUploadingAsset || !canUploadToAssetLibrary) ? (isDark ? 'text-zinc-600 cursor-not-allowed' : 'text-gray-300 cursor-not-allowed') : (isDark ? 'hover:bg-zinc-800 hover:text-cyan-300 text-zinc-300' : 'hover:bg-gray-200 hover:text-cyan-600 text-gray-500')}`} onClick={(e) => { e.stopPropagation(); if (!isUploadingAsset && canUploadToAssetLibrary) onUploadToAssetLibrary?.(data.id); }} onTouchEnd={(e) => { e.preventDefault(); e.stopPropagation(); if (!isUploadingAsset && canUploadToAssetLibrary) onUploadToAssetLibrary?.(data.id); }} disabled={isUploadingAsset || !canUploadToAssetLibrary} data-interactive="true">{isUploadingAsset ? <Icons.Loader2 size={12} className="animate-spin" /> : <Icons.Album size={12} />}</button>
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
             {data.isLoading && <LoadingOverlay />}
        </div>

        {isSelectedAndStable && showControls && (
            <div className="absolute top-full left-1/2 -translate-x-1/2 w-full min-w-[560px] max-w-[calc(100vw-20px)] pt-3 z-[70] pointer-events-auto" onMouseDown={(e) => { if (e.button !== 1) e.stopPropagation(); }} onTouchStart={(e) => e.stopPropagation()} data-interactive="true">
                 {inputs.length > 0 && <LocalInputThumbnails inputs={inputs} ready={deferredInputs} isDark={isDark} />}
                 <div className={`${controlPanelBg} rounded-2xl p-3 shadow-2xl flex flex-col gap-3 border`}>
                      <div className="flex flex-col" data-interactive="true">
                          <ContentEditablePromptInput 
                              ref={inputRef}
                              value={promptDraft}
                              onChange={handlePromptChange}
                              onBlur={() => commitPromptToNode()}
                              isDark={isDark}
                              placeholder="Enter image description..."
                          />
                          
                          {/* Image/Video Token Insertion Buttons */}
                          {inputs.length > 0 && (
                              <div className="flex justify-end gap-1.5 mt-2" data-interactive="true" onTouchStart={(e) => e.stopPropagation()}>
                                  {(() => {
                                      let imageCount = 0;
                                      let videoCount = 0;
                                      const orderedInputs = inputs
                                          .map((input, index) => ({ input, index }))
                                          .sort((a, b) => {
                                              const getKindOrder = (item: typeof a) => item.input.isVideo ? 1 : 0;
                                              return getKindOrder(a) - getKindOrder(b) || a.index - b.index;
                                          });
                                      return orderedInputs.map(({ input, index }) => {
                                          let tokenText: string;
                                          if (input.isVideo) {
                                              videoCount++;
                                              tokenText = `@video ${videoCount}`;
                                          } else {
                                              imageCount++;
                                              tokenText = `@image ${imageCount}`;
                                          }
                                          return (
                                              <button 
                                                  key={index}
                                                  onClick={() => inputRef.current?.insertText(tokenText)}
                                                  onTouchStart={(e) => e.stopPropagation()}
                                                  onTouchEnd={(e) => { 
                                                      e.preventDefault(); 
                                                      e.stopPropagation(); 
                                                      inputRef.current?.insertText(tokenText);
                                                  }}
                                                  className={`px-2 py-1 rounded-md text-[10px] font-bold flex items-center gap-1 transition-all shadow-sm ${
                                                      isDark 
                                                        ? 'bg-zinc-800 hover:bg-zinc-700 text-purple-400 border border-zinc-700 hover:border-zinc-600' 
                                                        : 'bg-gray-100 hover:bg-gray-200 text-purple-600 border border-gray-200 hover:border-gray-300'
                                                  }`}
                                                  title={input.isVideo ? "Insert video token" : "Insert image token"}
                                                  data-interactive="true"
                                              >
                                                  <span>{tokenText}</span>
                                                  <Icons.ArrowRightLeft size={10} className="rotate-45 opacity-60"/>
                                              </button>
                                          );
                                      });
                                  })()}
                              </div>
                          )}
                      </div>
                      
                      <div className="flex items-center justify-between gap-2 h-7">
                          <LocalCustomDropdown options={groupedImageModels} value={data.model || 'BananaPro'} onChange={(val: any) => applyImmediateNodeUpdates({ model: val })} isOpen={activeDropdown === 'model'} onToggle={() => setActiveDropdown(activeDropdown === 'model' ? null : 'model')} onClose={() => setActiveDropdown(null)} width="w-[200px]" triggerWidth="w-[112px]" showOptionIcons isDark={isDark} />
                          <div className={`w-px h-3 ${dividerColor}`}></div>
                          <div className="flex items-center gap-1" data-interactive="true">
                              <LocalCustomDropdown icon={Icons.Crop} options={supportedRatios} value={data.aspectRatio || '1:1'} onChange={handleRatioChange} isOpen={activeDropdown === 'ratio'} onToggle={() => setActiveDropdown(activeDropdown === 'ratio' ? null : 'ratio')} onClose={() => setActiveDropdown(null)} isDark={isDark} />
                              <LocalCustomDropdown icon={Icons.Monitor} options={supportedResolutions} value={data.resolution || '1k'} onChange={(val: any) => applyImmediateNodeUpdates({ resolution: val })} isOpen={activeDropdown === 'res'} onToggle={() => setActiveDropdown(activeDropdown === 'res' ? null : 'res')} onClose={() => setActiveDropdown(null)} disabledOptions={['1k', '2k', '4k'].filter(r => !supportedResolutions.includes(r))} isDark={isDark} />
                              {isGptImageFamily && qualityOptions.length > 0 && (
                                  <LocalCustomDropdown icon={Icons.Sliders} options={qualityOptions} value={data.quality || 'medium'} onChange={(val: any) => applyImmediateNodeUpdates({ quality: val })} isOpen={activeDropdown === 'quality'} onToggle={() => setActiveDropdown(activeDropdown === 'quality' ? null : 'quality')} onClose={() => setActiveDropdown(null)} isDark={isDark} />
                              )}
                              <LocalCustomDropdown icon={Icons.Layers} options={[1, 2, 3, 4]} value={data.count || 1} onChange={(val: any) => applyImmediateNodeUpdates({ count: val })} isOpen={activeDropdown === 'count'} onToggle={() => setActiveDropdown(activeDropdown === 'count' ? null : 'count')} onClose={() => setActiveDropdown(null)} isDark={isDark} />
                              
                              <button 
                                  className={`h-full px-2 rounded flex items-center justify-center transition-colors ${canOptimize ? (data.promptOptimize ? (isDark ? 'text-cyan-400 bg-cyan-500/10' : 'text-cyan-600 bg-cyan-50') : (isDark ? 'text-zinc-500 hover:text-gray-300 hover:bg-white/5' : 'text-gray-400 hover:text-gray-600 hover:bg-gray-100')) : (isDark ? 'text-zinc-700 opacity-50 cursor-not-allowed' : 'text-gray-200 opacity-50 cursor-not-allowed')}`} 
                                  onClick={() => canOptimize && applyImmediateNodeUpdates({ promptOptimize: !data.promptOptimize })}
                                  title={canOptimize ? `Prompt Optimization: ${data.promptOptimize ? 'ON' : 'OFF'}` : 'Prompt Optimization not supported'}
                                  disabled={!canOptimize}
                                  data-interactive="true"
                              >
                                  <Icons.Sparkles size={13} fill={data.promptOptimize && canOptimize ? "currentColor" : "none"} />
                              </button>
                          </div>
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
                              className={`ml-auto h-7 px-4 text-[10px] font-extrabold rounded-full flex items-center justify-center gap-1.5 transition-all shadow-lg shadow-cyan-500/20 whitespace-nowrap ${data.isLoading || !isConfigured ? 'opacity-50 cursor-not-allowed bg-zinc-500 text-white' : 'bg-cyan-500 hover:bg-cyan-400 hover:shadow-cyan-500/40 text-white'}`} 
                              disabled={data.isLoading || !isConfigured} 
                              title={!isConfigured ? 'Configure API Key in Settings' : 'Generate'} 
                              data-interactive="true"
                          >
                              {data.isLoading ? <Icons.Loader2 className="animate-spin" size={12}/> : <Icons.Wand2 size={12} />}<span>Generate</span>
                          </button>
                      </div>
                 </div>
            </div>
        )}
      </>
    );
};
