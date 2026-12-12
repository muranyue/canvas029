
import React, { useState, useEffect, useLayoutEffect, useRef, memo } from 'react';
import { Icons } from '../../Icons';
import { NodeData, NodeInputMedia } from '../../../types';
import { BrandIcon } from '../../modelIcons';

// --- Local Components (Extracted) ---

const stopPropagationUnlessMiddleButton = (e: React.MouseEvent<HTMLElement>) => {
    if (e.button !== 1) {
        e.stopPropagation();
    }
};

export const LocalEditableTitle: React.FC<{ title: string; onUpdate: (newTitle: string) => void, isDark?: boolean }> = ({ title, onUpdate, isDark = true }) => {
    const [isEditing, setIsEditing] = useState(false);
    const [editValue, setEditValue] = useState(title);
    const inputRef = useRef<HTMLInputElement>(null);
    const lastTapRef = useRef<number>(0);
    
    useEffect(() => { if (isEditing && inputRef.current) { inputRef.current.focus(); inputRef.current.select(); } }, [isEditing]);
    useEffect(() => { if (!isEditing) setEditValue(title); }, [title, isEditing]);
    const handleBlur = () => { setIsEditing(false); if (editValue.trim() && editValue !== title) onUpdate(editValue.trim().slice(0, 20)); else setEditValue(title); };
    
    // 澶勭悊绉诲姩绔弻鍑?
    const handleTap = (e: React.TouchEvent) => {
        e.stopPropagation();
        const now = Date.now();
        const timeSinceLastTap = now - lastTapRef.current;
        
        if (timeSinceLastTap < 300 && timeSinceLastTap > 0) {
            // 鍙屽嚮
            e.preventDefault();
            setIsEditing(true);
            setEditValue(title);
        }
        lastTapRef.current = now;
    };
    
    const inputBg = isDark ? 'bg-zinc-800 text-white border-zinc-600' : 'bg-white text-gray-900 border-gray-300 shadow-sm';
    const displayBg = isDark ? 'text-gray-300 hover:border-zinc-700 bg-[#1A1D21]/50' : 'text-gray-700 hover:border-gray-300 bg-white/50';

    return isEditing ? (
        <input ref={inputRef} type="text" value={editValue} onChange={(e) => setEditValue(e.target.value)} onBlur={handleBlur} onKeyDown={(e) => { if (e.key === 'Enter') handleBlur(); if (e.key === 'Escape') { setEditValue(title); setIsEditing(false); } }} className={`${inputBg} border rounded-lg px-2.5 py-1 outline-none w-[220px] text-base font-semibold`} onClick={(e) => e.stopPropagation()} onMouseDown={(e) => e.stopPropagation()} onTouchStart={(e) => e.stopPropagation()} data-interactive="true" />
    ) : (
        <div className={`${displayBg} font-semibold text-base px-2.5 py-1 rounded-lg cursor-text border border-transparent truncate max-w-[240px]`} onDoubleClick={(e) => { e.stopPropagation(); setIsEditing(true); setEditValue(title); }} onMouseDown={(e) => e.stopPropagation()} onTouchStart={handleTap} title={title} data-interactive="true">{title}</div>
    );
};

// Helper for Aspect Ratio Visualization
const AspectRatioIcon = ({ ratio, isDark, className }: { ratio: string, isDark: boolean, className?: string }) => {
    let w = 12, h = 12;
    const [rw, rh] = ratio.split(':').map(Number);
    if (!isNaN(rw) && !isNaN(rh)) {
        if (rw > rh) { w = 14; h = 14 * (rh/rw); }
        else { h = 14; w = 14 * (rw/rh); }
    }
    
    // Default fallback if no class provided
    const defaultClass = isDark ? 'border-gray-400' : 'border-gray-600';
    
    return (
        <div className={`flex items-center justify-center w-4 h-4`}>
            <div 
                style={{ width: w, height: h }} 
                className={`border-[1.5px] rounded-sm transition-all duration-200 ease-out ${className || defaultClass}`}
            ></div>
        </div>
    );
};

export const LocalCustomDropdown = ({
    options,
    value,
    onChange,
    isOpen,
    onToggle,
    onClose,
    icon: Icon,
    width = "w-max",
    align = "center",
    disabledOptions = [],
    isDark = true,
    showOptionIcons = false,
    triggerWidth = '',
}: any) => {
    const ref = useRef<HTMLDivElement>(null);
    const listRef = useRef<HTMLDivElement>(null);
    const [hoveredGroup, setHoveredGroup] = useState<string | null>(null);
    const [pinnedGroup, setPinnedGroup] = useState<string | null>(null);
    const [flyoutTop, setFlyoutTop] = useState<number>(0);
    const hoverTimeout = useRef<any>(null);

    useEffect(() => {
        const handleClickOutside = (event: MouseEvent) => { if (ref.current && !ref.current.contains(event.target as Node)) onClose(); };
        if (isOpen) document.addEventListener('mousedown', handleClickOutside, true);
        return () => document.removeEventListener('mousedown', handleClickOutside, true);
    }, [isOpen, onClose]);

    useEffect(() => {
        if (!isOpen) {
            setHoveredGroup(null);
            setPinnedGroup(null);
        }
    }, [isOpen]);

    const updateFlyoutTopForElement = (element: HTMLElement) => {
        const listEl = listRef.current;
        if (!listEl) return;

        const listOffsetTop = listEl.offsetTop || 0;
        const listScrollTop = listEl.scrollTop || 0;
        const itemOffsetTop = element.offsetTop || 0;
        const localTop = listOffsetTop + itemOffsetTop - listScrollTop;
        setFlyoutTop(Math.max(0, localTop));
    };

    const handleMouseEnterGroup = (label: string, e: React.MouseEvent) => {
        if (hoverTimeout.current) clearTimeout(hoverTimeout.current);
        updateFlyoutTopForElement(e.currentTarget as HTMLElement);
        setHoveredGroup(label);
    };

    const handleMouseLeave = () => {
        hoverTimeout.current = setTimeout(() => {
            setHoveredGroup(null);
        }, 200);
    };

    const handleMouseEnterFlyout = () => {
        if (hoverTimeout.current) clearTimeout(hoverTimeout.current);
    };

    const bgClass = isDark ? 'bg-[#18181B] border-zinc-700' : 'bg-white border-gray-200';
    const hoverClass = isDark ? 'hover:bg-white/5' : 'hover:bg-gray-100';
    const iconColor = isDark ? 'text-zinc-500 group-hover:text-zinc-300' : 'text-gray-400 group-hover:text-gray-600';
    const optionHover = isDark ? 'hover:bg-zinc-800 hover:text-gray-200' : 'hover:bg-gray-100 hover:text-gray-900';
    const activeItem = isDark ? 'bg-lime-500/10 text-lime-400' : 'bg-lime-50 text-lime-600';
    const flyoutBg = isDark ? 'bg-[#1A1D21] border-zinc-700' : 'bg-white border-gray-200';
    // Hovered group should temporarily override the pinned group so the flyout
    // follows the pointer, then fall back to the pinned group when hover leaves.
    const activeFlyoutGroup = hoveredGroup || pinnedGroup;
    const activeGroupItems = activeFlyoutGroup ? (options.find((o: any) => typeof o === 'object' && o.label === activeFlyoutGroup)?.items || []) : [];

    // Detect if this is likely an aspect ratio dropdown (options look like "16:9")
    const isRatioDropdown = options.length > 0 && typeof options[0] === 'string' && options[0].includes(':');
    // Detect if this is current value is a ratio
    const isRatioValue = typeof value === 'string' && value.includes(':');

    // Calculate dynamic class for AspectRatioIcon in Trigger to match other icons
    const ratioIconClass = isOpen 
        ? 'border-lime-400' 
        : (isDark ? 'border-zinc-500 group-hover:border-zinc-300' : 'border-gray-400 group-hover:border-gray-600');
    const showBrandIcons = showOptionIcons && !isRatioValue;
    const panelWidthClass = showOptionIcons ? `${width} min-w-[190px] max-w-[280px]` : `${width} min-w-[120px]`;
    const subMenuWidthClass = showOptionIcons ? 'w-[180px]' : 'w-[130px]';
    const triggerTextClass = showBrandIcons
        ? 'min-w-0 flex-1 truncate text-left'
        : (Icon || isRatioValue
            ? 'min-w-[16px] text-center whitespace-nowrap'
            : 'max-w-[70px] truncate');

    return (
        <div className="relative h-full flex items-center" ref={ref} data-interactive="true">
            <div className={`flex min-w-0 items-center gap-1 cursor-pointer group h-full px-1.5 rounded transition-colors ${triggerWidth} ${isOpen ? (isDark ? 'bg-white/5' : 'bg-gray-100') : ''} ${hoverClass}`} onClick={(e) => { e.stopPropagation(); onToggle(); }} onTouchEnd={(e) => { e.preventDefault(); e.stopPropagation(); onToggle(); }} data-interactive="true">
                {isRatioValue ? (
                    <AspectRatioIcon ratio={value} isDark={isDark} className={ratioIconClass} />
                ) : showBrandIcons ? (
                    <BrandIcon
                        label={String(value ?? '')}
                        size={11}
                        mode="model"
                        fallbackIcon={Icons.Database}
                        whiteOnDark={isDark}
                        className={isOpen ? 'opacity-100' : 'opacity-90'}
                    />
                ) : (
                    Icon && <Icon size={13} className={`transition-colors ${isOpen ? 'text-lime-400' : iconColor}`} />
                )}
                <span title={String(value ?? '')} className={`text-[10px] font-medium transition-colors select-none ${isOpen ? (isDark ? 'text-gray-200' : 'text-gray-900') : (isDark ? 'text-zinc-400 group-hover:text-zinc-200' : 'text-gray-500 group-hover:text-gray-700')} ${triggerTextClass}`}>{value}</span>
                {!Icon && !isRatioValue && <Icons.ChevronRight size={10} className={`transition-all duration-200 ${isOpen ? 'rotate-[-90deg] text-lime-400' : `rotate-90 ${isDark ? 'text-zinc-600 group-hover:text-zinc-400' : 'text-gray-400 group-hover:text-gray-600'}`}`} />}
            </div>

            {isOpen && (
                <div className={`absolute bottom-full mb-2 ${align === 'left' ? 'left-0' : align === 'right' ? 'right-0' : 'left-1/2 -translate-x-1/2'} ${panelWidthClass} ${bgClass} border rounded-lg shadow-2xl py-1 z-[100] animate-in fade-in slide-in-from-bottom-2 duration-150 overflow-visible`} onMouseDown={stopPropagationUnlessMiddleButton} onTouchStart={(e) => e.stopPropagation()} onWheel={(e) => e.stopPropagation()} data-interactive="true">
                    <div ref={listRef} className="max-h-[300px] overflow-y-auto custom-scrollbar p-1">
                        {options.map((opt: any) => {
                            const isGroup = typeof opt === 'object';
                            const label = isGroup ? opt.label : opt;
                            const isDisabled = !isGroup && disabledOptions.includes(label);
                            const isSelected = !isGroup && label === value;
                            const isGroupActive = isGroup && activeFlyoutGroup === label;
                            const containsSelection = isGroup && opt.items.includes(value);
                            
                            // Dynamic class for list item AspectRatioIcon
                            let itemRatioClass = '';
                            if (isSelected || isGroupActive || containsSelection) {
                                itemRatioClass = isDark ? 'border-lime-400' : 'border-lime-600';
                            } else {
                                itemRatioClass = isDark ? 'border-zinc-500 group-hover/item:border-zinc-300' : 'border-gray-400 group-hover/item:border-gray-600';
                            }

                            return (
                                <div 
                                    key={label}
                                    className={`relative px-3 py-1.5 text-[10px] font-medium rounded-md transition-colors flex items-center justify-between group/item cursor-pointer
                                        ${isDisabled 
                                            ? 'text-zinc-600 cursor-not-allowed opacity-50' 
                                            : (isSelected || isGroupActive
                                                ? activeItem 
                                                : (containsSelection 
                                                    ? (isDark ? 'text-lime-400' : 'text-lime-600') + ` ${optionHover}`
                                                    : (isDark ? 'text-zinc-400' : 'text-gray-500') + ` ${optionHover}`
                                                  )
                                            )
                                        }
                                    `}
                                    onMouseEnter={(e) => {
                                        if (isGroup) handleMouseEnterGroup(label, e);
                                        else if (!pinnedGroup) setHoveredGroup(null);
                                    }}
                                    onMouseLeave={handleMouseLeave}
                                    onClick={(e) => { 
                                        e.stopPropagation(); 
                                        if (!isGroup && !isDisabled) { onChange(label); onClose(); }
                                        // 绉诲姩绔細鐐瑰嚮鍒嗙粍椤规椂鏄剧ず浜岀骇鑿滃崟
                                        if (isGroup) {
                                            updateFlyoutTopForElement(e.currentTarget as HTMLElement);
                                            setPinnedGroup((prev) => (prev === label ? null : label));
                                            setHoveredGroup(label);
                                        }
                                    }}
                                    onTouchEnd={(e) => {
                                        e.preventDefault();
                                        e.stopPropagation();
                                        if (!isGroup && !isDisabled) { onChange(label); onClose(); }
                                        // 绉诲姩绔細鐐瑰嚮鍒嗙粍椤规椂鏄剧ず浜岀骇鑿滃崟
                                        if (isGroup) { 
                                            updateFlyoutTopForElement(e.currentTarget as HTMLElement);
                                            setPinnedGroup((prev) => (prev === label ? null : label));
                                            setHoveredGroup(label); 
                                        }
                                    }}
                                >
                                    <div className="flex items-center gap-2 min-w-0">
                                        {isRatioDropdown && <AspectRatioIcon ratio={label} isDark={isDark} className={itemRatioClass} />}
                                        {showOptionIcons && !isRatioDropdown && (
                                            <BrandIcon label={String(label)} size={12} mode="model" fallbackIcon={Icons.Database} whiteOnDark={isDark} className={isDark ? 'opacity-90' : 'opacity-100'} />
                                        )}
                                        <span className="whitespace-nowrap pr-2">{label}</span>
                                    </div>
                                    {isSelected && <Icons.Check size={10} className="text-lime-400 shrink-0 ml-2" />}
                                    {isGroup && <Icons.ChevronRight size={10} className={`shrink-0 ml-2 ${isGroupActive ? 'text-lime-400' : (isDark ? 'text-zinc-600' : 'text-gray-300')}`} />}
                                </div>
                            );
                        })}
                    </div>
                    {activeFlyoutGroup && activeGroupItems.length > 0 && (
                        <div 
                            className={`absolute left-full ml-1.5 ${subMenuWidthClass} ${flyoutBg} border rounded-lg shadow-2xl py-1 z-[110] animate-in fade-in slide-in-from-left-2 duration-150 before:absolute before:-left-4 before:top-0 before:h-full before:w-4 before:bg-transparent`}
                            style={{ top: flyoutTop }}
                            onMouseEnter={handleMouseEnterFlyout}
                            onMouseLeave={handleMouseLeave}
                            data-interactive="true"
                        >
                            <div className="max-h-[250px] overflow-y-auto custom-scrollbar p-1">
                                {activeGroupItems.map((subItem: string) => {
                                    const isSubSelected = subItem === value;
                                    return (
                                        <div 
                                            key={subItem}
                                            className={`px-3 py-1.5 text-[10px] font-medium rounded-md transition-colors flex items-center justify-between cursor-pointer mb-0.5
                                                ${isSubSelected ? activeItem : optionHover}
                                                ${!isSubSelected && isDark ? 'text-gray-300' : ''} 
                                            `}
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                onChange(subItem);
                                                onClose();
                                            }}
                                            onTouchEnd={(e) => {
                                                e.preventDefault();
                                                e.stopPropagation();
                                                onChange(subItem);
                                                onClose();
                                            }}
                                        >
                                            <div className="flex items-center gap-2 min-w-0">
                                                {showOptionIcons && (
                                                    <BrandIcon label={subItem} size={12} mode="model" fallbackIcon={Icons.Database} whiteOnDark={isDark} className={isDark ? 'opacity-90' : 'opacity-100'} />
                                                )}
                                                <span className="whitespace-nowrap">{subItem}</span>
                                            </div>
                                            {isSubSelected && <Icons.Check size={10} className="text-lime-400 shrink-0 ml-2" />}
                                        </div>
                                    );
                                })}
                            </div>
                        </div>
                    )}
                </div>
            )}
        </div>
    );
};

export const LocalThumbnailItem = memo(({ src, index, isDark }: { src: string, index: number, isDark: boolean }) => {
    const imgRef = useRef<HTMLImageElement>(null);
    const [loaded, setLoaded] = useState(false);
    // Reveal cached images instantly (skip the fade-in) to avoid the perceived lag.
    const [instant, setInstant] = useState(false);

    // A cached image can already be `complete` before React attaches onLoad, so the
    // load event is missed and the thumbnail would stay invisible. Detect that
    // synchronously on mount (and on src change) and reveal it immediately.
    useLayoutEffect(() => {
        const img = imgRef.current;
        if (img && img.complete && img.naturalWidth > 0) {
            setInstant(true);
            setLoaded(true);
        }
    }, [src]);

    return (
        <div className={`relative w-[48px] h-[48px] flex-shrink-0 border rounded-lg overflow-hidden shadow-sm group/thumb cursor-pointer hover:border-lime-500/50 transition-colors ${isDark ? 'border-zinc-700 bg-black/40' : 'border-gray-300 bg-gray-100'}`}>
            <div className={`absolute inset-0 ${isDark ? 'bg-zinc-800/50' : 'bg-gray-200'}`} />
            <img ref={imgRef} src={src} className="absolute inset-0 w-full h-full object-cover will-change-[clip-path]" draggable={false} decoding="async" onLoad={() => setLoaded(true)} onError={() => setLoaded(true)} style={{ clipPath: loaded ? 'inset(0 0 0% 0)' : 'inset(0 0 100% 0)', opacity: loaded ? 1 : 0, transition: instant ? 'none' : 'clip-path 0.8s ease-out, opacity 0.3s ease-in' }} />
            <div className="absolute top-0 right-0 bg-black/60 backdrop-blur-sm text-white text-[9px] font-bold px-1.5 rounded-bl z-10">{index + 1}</div>
        </div>
    );
});

export const LocalInputThumbnails = memo(({ inputs, ready, isDark }: { inputs: NodeInputMedia[], ready: boolean, isDark: boolean }) => {
    if (!inputs || inputs.length === 0) return null;

    const getInputKind = (input: NodeInputMedia): 'audio' | 'video' | 'image' =>
        input.isAudio ? 'audio' : input.isVideo ? 'video' : 'image';

    return (
       <div className="flex justify-center gap-2 pb-2 overflow-x-auto no-scrollbar min-h-[56px]">
           {inputs.slice(0, 8).map((input, i) => (
               ready ? (input.isAudio ? (
                   <div key={input.src + i} className={`relative w-[48px] h-[48px] flex-shrink-0 border rounded-lg overflow-hidden shadow-sm flex items-center justify-center ${isDark ? 'border-zinc-700 bg-amber-400/10 text-amber-300' : 'border-amber-200 bg-amber-50 text-amber-600'}`} title="Audio reference">
                       <Icons.AudioLines size={18} />
                       <div className="absolute top-0 right-0 bg-black/60 backdrop-blur-sm text-white text-[9px] font-bold px-1.5 rounded-bl z-10">{inputs.slice(0, i + 1).filter((candidate) => getInputKind(candidate) === 'audio').length}</div>
                   </div>
               ) : <LocalThumbnailItem key={input.src + i} src={input.src} index={inputs.slice(0, i + 1).filter((candidate) => getInputKind(candidate) === getInputKind(input)).length - 1} isDark={isDark} />) : <div key={i} className={`relative w-[48px] h-[48px] flex-shrink-0 border rounded-lg overflow-hidden shadow-sm ${isDark ? 'border-zinc-700 bg-black/40' : 'bg-gray-100 border-gray-300'}`}><div className={`absolute inset-0 ${isDark ? 'bg-zinc-800/50' : 'bg-gray-200'}`} /></div>
           ))}
       </div>
    );
});

export const VideoPreview = ({ src, isDark }: { src: string, isDark: boolean }) => {
    const videoRef = useRef<HTMLVideoElement>(null);
    const [isPlaying, setIsPlaying] = useState(false);
    const togglePlay = (e: React.MouseEvent) => {
        e.stopPropagation();
        const v = videoRef.current;
        if (!v) return;
        if (v.paused) {
            void v.play();
        } else {
            v.pause();
        }
    };

    useEffect(() => {
        const v = videoRef.current;
        if (!v) return;
        const onPlay = () => setIsPlaying(true);
        const onPause = () => setIsPlaying(false);
        v.addEventListener('play', onPlay);
        v.addEventListener('pause', onPause);
        // Ensure default is paused in canvas.
        v.pause();
        setIsPlaying(false);
        return () => {
            v.removeEventListener('play', onPlay);
            v.removeEventListener('pause', onPause);
        };
    }, [src]);

    return (
        <div className="relative w-full h-full group/video">
            <video ref={videoRef} src={src} className="w-full h-full object-cover pointer-events-none" loop muted playsInline preload="metadata" draggable={false} />
            <div className="absolute bottom-3 left-3 z-30 pointer-events-auto opacity-100 group-hover/video:opacity-100 transition-opacity">
                <button onClick={togglePlay} className={`w-8 h-8 rounded-full flex items-center justify-center backdrop-blur-md border transition-all shadow-sm ${isDark ? 'bg-black/60 border-white/10 text-white hover:bg-black/80 hover:scale-110' : 'bg-white/60 border-black/10 text-black hover:bg-white/80 hover:scale-110'}`} data-interactive="true">
                    {isPlaying ? <Icons.Pause size={14} fill="currentColor" /> : <Icons.Play size={14} fill="currentColor" className="ml-0.5" />}
                </button>
            </div>
        </div>
    );
};

export const safeDownload = async (src: string) => {
    try {
      const isVideo = /\.(mp4|webm|mov|mkv)(\?|$)/i.test(src);
      const response = await fetch(src);
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a'); 
      link.href = url; 
      link.download = `download_${Date.now()}.${isVideo ? 'mp4' : 'png'}`;
      document.body.appendChild(link); link.click(); document.body.removeChild(link); URL.revokeObjectURL(url);
    } catch (e) {
      const link = document.createElement('a'); link.href = src; link.download = `download_${Date.now()}`; link.target = "_blank"; document.body.appendChild(link); link.click(); document.body.removeChild(link);
    }
};

export const LocalMediaStack: React.FC<{ data: NodeData, updateData: any, currentSrc: string | undefined, onMaximize?: (id: string, media?: { url: string; type: 'image' | 'video' }) => void, isDark?: boolean, selected?: boolean }> = ({ 
    data, updateData, currentSrc, onMaximize, isDark = true, selected
}) => {
    const stackRef = useRef<HTMLDivElement>(null);
    const artifacts = data.outputArtifacts || [];
    const originalArtifacts = data.outputOriginalArtifacts || [];
    const sortedArtifacts = (() => {
        const entries: { displaySrc: string; originalSrc: string; isVideo: boolean }[] = [];
        const seen = new Set<string>();
        const isVideoNode = data.type === 'TEXT_TO_VIDEO';
        const isVideoUrl = (src?: string) => !!src && /\.(mp4|webm|mov|mkv)(\?|$)/i.test(src);
        const append = (displaySrc?: string, originalSrc?: string, isVideoHint?: boolean) => {
            const display = displaySrc || originalSrc || '';
            const original = originalSrc || displaySrc || '';
            if (!display) return;
            const isVideo = isVideoHint ?? (isVideoNode || isVideoUrl(display) || isVideoUrl(original));
            const key = `${display}|||${original}|||${isVideo ? 'v' : 'i'}`;
            if (seen.has(key)) return;
            seen.add(key);
            entries.push({ displaySrc: display, originalSrc: isVideo ? display : original, isVideo });
        };

        if (currentSrc) {
            append(
                currentSrc,
                isVideoNode ? currentSrc : (data.originalImageSrc || currentSrc),
                isVideoNode || isVideoUrl(currentSrc)
            );
        }

        const total = Math.max(artifacts.length, originalArtifacts.length);
        for (let i = 0; i < total; i++) {
            const displaySrc = artifacts[i] || originalArtifacts[i];
            const isVideo = isVideoNode || isVideoUrl(displaySrc) || isVideoUrl(originalArtifacts[i]);
            const originalSrc = isVideo
                ? (displaySrc || originalArtifacts[i])
                : (originalArtifacts[i] || '');
            append(displaySrc, originalSrc, isVideo);
        }

        return entries;
    })();
    const showBadge = !data.isStackOpen && sortedArtifacts.length > 1;

    useEffect(() => {
        const handleClickOutside = (event: MouseEvent) => { if (data.isStackOpen && stackRef.current && !stackRef.current.contains(event.target as Node)) updateData(data.id, { isStackOpen: false }); };
        if (data.isStackOpen) document.addEventListener('mousedown', handleClickOutside);
        return () => document.removeEventListener('mousedown', handleClickOutside);
    }, [data.isStackOpen, data.id, updateData]);

    if (data.isStackOpen) {
        return (
            <div ref={stackRef} className="absolute top-0 left-0 h-full flex gap-4 z-[100] animate-in fade-in zoom-in-95 duration-200" onTouchStart={(e) => e.stopPropagation()} data-interactive="true">
                {sortedArtifacts.map((entry, index) => {
                    const isMain = index === 0;
                    const isVideo = entry.isVideo;
                    return (
                      <div key={entry.displaySrc + index} className={`relative h-full rounded-xl border ${isDark ? 'border-zinc-800 bg-black' : 'border-gray-200 bg-white'} overflow-hidden shadow-2xl flex-shrink-0 group/card ${isMain ? 'ring-2 ring-lime-500/50' : ''}`} style={{ width: data.width }}>
                           {isVideo ? (
                               <video src={entry.displaySrc} className="w-full h-full object-cover" controls={isMain} muted loop playsInline preload="metadata" />
                           ) : (
                               <img src={entry.displaySrc} className={`w-full h-full object-contain ${isDark ? 'bg-[#09090b]' : 'bg-gray-50'}`} draggable={false} onMouseDown={(e) => e.preventDefault()} />
                           )}
                           <div className="absolute bottom-2 right-2 flex items-center gap-1.5 z-20 pointer-events-auto">
                               {!isMain && <button className="h-6 px-2 bg-black/40 hover:bg-black/60 backdrop-blur-md border border-white/10 rounded-md text-[9px] font-bold text-white transition-colors flex items-center gap-1 shadow-sm" onClick={(e) => { e.stopPropagation(); updateData(data.id, isVideo ? { videoSrc: entry.displaySrc, isStackOpen: false } : { imageSrc: entry.displaySrc, originalImageSrc: entry.originalSrc, isStackOpen: false }); }} onTouchEnd={(e) => { e.preventDefault(); e.stopPropagation(); updateData(data.id, isVideo ? { videoSrc: entry.displaySrc, isStackOpen: false } : { imageSrc: entry.displaySrc, originalImageSrc: entry.originalSrc, isStackOpen: false }); }} data-interactive="true"><Icons.Check size={10} className="text-lime-400" /><span>Main</span></button>}
                               <button className="w-6 h-6 flex items-center justify-center bg-black/40 hover:bg-black/60 backdrop-blur-md border border-white/10 rounded-md text-white transition-colors shadow-sm" onClick={(e) => { e.stopPropagation(); onMaximize?.(data.id, { url: isVideo ? entry.displaySrc : entry.originalSrc, type: isVideo ? 'video' : 'image' }); }} onTouchEnd={(e) => { e.preventDefault(); e.stopPropagation(); onMaximize?.(data.id, { url: isVideo ? entry.displaySrc : entry.originalSrc, type: isVideo ? 'video' : 'image' }); }} data-interactive="true"><Icons.Maximize2 size={12}/></button>
                               <button className="w-6 h-6 flex items-center justify-center bg-black/40 hover:bg-black/60 backdrop-blur-md border border-white/10 rounded-md text-white transition-colors shadow-sm" onClick={(e) => { e.stopPropagation(); e.preventDefault(); safeDownload(isVideo ? entry.displaySrc : entry.originalSrc); }} onTouchEnd={(e) => { e.preventDefault(); e.stopPropagation(); safeDownload(isVideo ? entry.displaySrc : entry.originalSrc); }} data-interactive="true"><Icons.Download size={12}/></button>
                           </div>
                           <div className="absolute top-2 left-2 px-1.5 py-0.5 bg-black/60 backdrop-blur-md rounded text-[9px] text-white font-mono border border-white/10 select-none">#{index + 1}</div>
                      </div>
                    );
                })}
                <div className="flex flex-col justify-center h-full pl-2 pr-6"><button className={`w-10 h-10 rounded-full border flex items-center justify-center transition-all shadow-lg ${isDark ? 'bg-zinc-900 border-zinc-700 text-zinc-400 hover:text-white hover:bg-zinc-800' : 'bg-white border-gray-200 text-gray-500 hover:text-gray-800 hover:bg-gray-50'}`} onClick={(e) => { e.stopPropagation(); updateData(data.id, { isStackOpen: false }); }} onTouchEnd={(e) => { e.preventDefault(); e.stopPropagation(); updateData(data.id, { isStackOpen: false }); }} data-interactive="true"><Icons.X size={20} /></button></div>
            </div>
        );
    }
    
    const isVideo = data.type === 'TEXT_TO_VIDEO' || (currentSrc && /\.(mp4|webm|mov|mkv)(\?|$)/i.test(currentSrc));

    return (
        <>
           {isVideo ? (
               currentSrc && <VideoPreview src={currentSrc} isDark={isDark || false} />
           ) : (
               currentSrc && <img src={currentSrc} className={`w-full h-full object-contain pointer-events-none ${isDark ? 'bg-[#09090b]' : 'bg-gray-50'}`} alt="Generated" draggable={false} />
           )}
           {showBadge && <div className="absolute top-2 right-2 bg-black/30 backdrop-blur-md hover:bg-black/50 text-white text-[10px] px-2 py-1 rounded-full flex items-center gap-1 border border-white/10 z-30 pointer-events-auto cursor-pointer select-none shadow-lg transition-colors group/badge" onClick={(e) => { e.stopPropagation(); updateData(data.id, { isStackOpen: true }); }} onTouchStart={(e) => e.stopPropagation()} onTouchEnd={(e) => { e.preventDefault(); e.stopPropagation(); updateData(data.id, { isStackOpen: true }); }} data-interactive="true"><Icons.Layers size={10} className="text-lime-400"/><span className="font-bold tabular-nums">{sortedArtifacts.length}</span><Icons.ChevronRight size={10} className="text-zinc-400 group-hover/badge:text-white" /></div>}
        </>
    );
};

export const LoadingOverlay = () => {
    return (
        <div className="absolute inset-0 z-50 flex items-center justify-center rounded-xl overflow-hidden pointer-events-none border border-white/10 shadow-inner">
             
             {/* Liquid Pigment Background Base */}
             <div className="absolute inset-0 bg-[#1A1A2E] z-0" />

             {/* Organic Moving Blobs - Low Saturation Creamy Colors */}
             <div className="absolute inset-0 z-0 overflow-hidden opacity-60 mix-blend-screen filter blur-[80px]">
                 {/* Blob 1: Misty Purple */}
                 <div className="absolute top-[-20%] left-[-20%] w-[80%] h-[80%] bg-[rgba(160,150,220,0.6)] rounded-full animate-blob-1" />
                 
                 {/* Blob 2: Dusty Cyan */}
                 <div className="absolute bottom-[-20%] right-[-20%] w-[80%] h-[80%] bg-[rgba(130,180,200,0.6)] rounded-full animate-blob-2" />
                 
                 {/* Blob 3: Muted Pink */}
                 <div className="absolute top-[30%] left-[30%] w-[60%] h-[60%] bg-[rgba(220,160,180,0.5)] rounded-full animate-blob-3" />
             </div>

             {/* Frosted Glass Overlay - Top Layer */}
             <div className="absolute inset-0 bg-white/5 backdrop-blur-sm z-10" />
            
            {/* Center Loader UI */}
            <div className="relative z-20 flex flex-col items-center gap-2">
                <div className="p-3 bg-white/10 rounded-full border border-white/20 backdrop-blur-xl shadow-2xl relative overflow-hidden ring-1 ring-white/30">
                    <div className="absolute inset-0 bg-white/20 blur-xl rounded-full animate-pulse" />
                    <Icons.Loader2 size={24} className="text-white drop-shadow-md animate-spin relative z-10" />
                </div>
            </div>
        </div>
    );
};


