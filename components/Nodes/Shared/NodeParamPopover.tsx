import React, { useEffect, useMemo, useRef } from 'react';
import { Icons } from '../../Icons';
import { NodeInputMedia } from '../../../types';

const stopPropagationUnlessMiddleButton = (e: React.MouseEvent<HTMLElement>) => {
    if (e.button !== 1) {
        e.stopPropagation();
    }
};

export interface ReferenceInputStripProps {
    inputs: NodeInputMedia[];
    ready: boolean;
    isDark: boolean;
    onSelectInput: (originalIndex: number, tokenText: string) => void;
    onRemoveInput?: (connectionId: string) => void;
    onAddInput?: () => void;
    modeBadge?: React.ReactNode;
}

export const ReferenceInputStrip: React.FC<ReferenceInputStripProps> = ({
    inputs,
    ready,
    isDark,
    onSelectInput,
    onRemoveInput,
    onAddInput,
    modeBadge,
}) => {
    const orderedItems = useMemo(() => {
        let imageCount = 0;
        let videoCount = 0;
        let audioCount = 0;

        return (inputs || [])
            .map((input, index) => ({ input, index }))
            .sort((a, b) => {
                const kindOrder = (item: typeof a) => (item.input.isAudio ? 2 : item.input.isVideo ? 1 : 0);
                return kindOrder(a) - kindOrder(b) || a.index - b.index;
            })
            .map(({ input, index }) => {
                if (input.isAudio) {
                    audioCount++;
                    return {
                        input,
                        index,
                        tokenText: `@audio ${audioCount}`,
                        badge: `音${audioCount}`,
                        kind: 'audio' as const,
                    };
                }
                if (input.isVideo) {
                    videoCount++;
                    return {
                        input,
                        index,
                        tokenText: `@video ${videoCount}`,
                        badge: `视${videoCount}`,
                        kind: 'video' as const,
                    };
                }
                imageCount++;
                return {
                    input,
                    index,
                    tokenText: `@image ${imageCount}`,
                    badge: `图${imageCount}`,
                    kind: 'image' as const,
                };
            });
    }, [inputs]);

    return (
        <div className="px-2.5 pt-1.5 pb-1 flex items-center justify-between gap-2.5" data-interactive="true">
            <div
                className="flex items-center gap-2 overflow-x-auto no-scrollbar py-1.5 px-0.5 min-w-0 flex-1"
                onWheel={(e) => e.stopPropagation()}
            >
                {orderedItems.length === 0 ? (
                    <>
                        <div
                            className={`w-11 h-11 rounded-xl border flex items-center justify-center shrink-0 ${
                                isDark
                                    ? 'bg-[#242428] border-white/[0.08] text-zinc-400'
                                    : 'bg-gray-100 border-gray-200 text-gray-500'
                            }`}
                            title="参考输入区"
                        >
                            <Icons.MousePointer2 size={17} />
                        </div>
                        <div className={`w-px h-5 shrink-0 ${isDark ? 'bg-white/[0.08]' : 'bg-gray-200'}`} />
                        <button
                            type="button"
                            onClick={(e) => {
                                e.stopPropagation();
                                onAddInput?.();
                            }}
                            onMouseDown={stopPropagationUnlessMiddleButton}
                            onTouchStart={(e) => e.stopPropagation()}
                            onTouchEnd={(e) => {
                                e.preventDefault();
                                e.stopPropagation();
                                onAddInput?.();
                            }}
                            className={`w-11 h-11 rounded-xl border border-dashed flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
                                isDark
                                    ? 'border-white/[0.16] bg-white/[0.02] text-zinc-500 hover:border-lime-400/70 hover:text-lime-400 hover:bg-lime-500/[0.06]'
                                    : 'border-gray-300 bg-gray-50/70 text-gray-400 hover:border-lime-500/70 hover:text-lime-600 hover:bg-lime-50/80'
                            }`}
                            title="从当前画布选择参考素材"
                            aria-label="从当前画布选择参考素材"
                            data-interactive="true"
                        >
                            <Icons.Plus size={18} />
                        </button>
                        {modeBadge}
                    </>
                ) : (
                    <>
                        {modeBadge}
                        {orderedItems.map((item) => {
                            const tileBorder = isDark
                                ? 'border-white/[0.10] bg-[#222225] hover:border-lime-400/60'
                                : 'border-gray-200 bg-white hover:border-lime-500/60';

                            return (
                                <div
                                    key={`${item.input.connectionId || item.input.src}-${item.index}`}
                                    className="relative shrink-0 group/tile"
                                >
                                    <button
                                        type="button"
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            onSelectInput(item.index, item.tokenText);
                                        }}
                                        onMouseDown={stopPropagationUnlessMiddleButton}
                                        onTouchStart={(e) => e.stopPropagation()}
                                        onTouchEnd={(e) => {
                                            e.preventDefault();
                                            e.stopPropagation();
                                            onSelectInput(item.index, item.tokenText);
                                        }}
                                        title={`点击插入 ${item.tokenText}`}
                                        className={`relative w-11 h-11 rounded-xl border overflow-hidden shrink-0 transition-all hover:scale-[1.03] cursor-pointer ${tileBorder}`}
                                        data-interactive="true"
                                    >
                                        {!ready ? (
                                            <div className={`w-full h-full ${isDark ? 'bg-zinc-800/70' : 'bg-gray-200'}`} />
                                        ) : item.kind === 'audio' ? (
                                            <div className={`w-full h-full flex items-center justify-center ${isDark ? 'bg-amber-500/10 text-amber-300' : 'bg-amber-50 text-amber-600'}`}>
                                                <Icons.AudioLines size={18} />
                                            </div>
                                        ) : item.kind === 'video' ? (
                                            <video
                                                src={item.input.src}
                                                className="w-full h-full object-cover pointer-events-none"
                                                muted
                                                playsInline
                                                preload="metadata"
                                                draggable={false}
                                            />
                                        ) : (
                                            <img
                                                src={item.input.src}
                                                alt={item.tokenText}
                                                className="w-full h-full object-cover pointer-events-none"
                                                loading="lazy"
                                                decoding="async"
                                                draggable={false}
                                            />
                                        )}
                                        <span className="absolute bottom-0 right-0 px-1 py-[1px] rounded-tl-md bg-black/70 text-white text-[10px] font-semibold leading-none backdrop-blur-sm">
                                            {item.badge}
                                        </span>
                                    </button>
                                    {item.input.connectionId && onRemoveInput && (
                                        <button
                                            type="button"
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                e.preventDefault();
                                                onRemoveInput(item.input.connectionId!);
                                            }}
                                            onMouseDown={(e) => {
                                                e.stopPropagation();
                                                e.preventDefault();
                                            }}
                                            onTouchStart={(e) => e.stopPropagation()}
                                            onTouchEnd={(e) => {
                                                e.preventDefault();
                                                e.stopPropagation();
                                                onRemoveInput(item.input.connectionId!);
                                            }}
                                            title="移除此参考素材"
                                            aria-label="移除此参考素材"
                                            className={`absolute -top-1.5 -right-1.5 w-[18px] h-[18px] rounded-full border flex items-center justify-center shadow-md transition-all z-20 cursor-pointer ${
                                                isDark
                                                    ? 'bg-zinc-900/95 border-white/20 text-zinc-300 hover:bg-red-500 hover:border-red-400 hover:text-white'
                                                    : 'bg-white border-gray-300 text-gray-500 hover:bg-red-500 hover:border-red-500 hover:text-white'
                                            }`}
                                            data-interactive="true"
                                        >
                                            <Icons.X size={10} strokeWidth={2.5} />
                                        </button>
                                    )}
                                </div>
                            );
                        })}
                        {onAddInput && (
                            <button
                                type="button"
                                onClick={(e) => {
                                    e.stopPropagation();
                                    onAddInput();
                                }}
                                onMouseDown={stopPropagationUnlessMiddleButton}
                                onTouchStart={(e) => e.stopPropagation()}
                                onTouchEnd={(e) => {
                                    e.preventDefault();
                                    e.stopPropagation();
                                    onAddInput();
                                }}
                                className={`w-11 h-11 rounded-xl border border-dashed flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
                                    isDark
                                        ? 'border-white/[0.16] bg-white/[0.02] text-zinc-500 hover:border-lime-400/70 hover:text-lime-400 hover:bg-lime-500/[0.06]'
                                        : 'border-gray-300 bg-gray-50/70 text-gray-400 hover:border-lime-500/70 hover:text-lime-600 hover:bg-lime-50/80'
                                }`}
                                title="从当前画布添加更多参考素材"
                                aria-label="从当前画布添加更多参考素材"
                                data-interactive="true"
                            >
                                <Icons.Plus size={18} />
                            </button>
                        )}
                    </>
                )}
            </div>
            <span className={`text-[13px] shrink-0 hidden sm:inline select-none ${isDark ? 'text-zinc-500' : 'text-gray-400'}`}>
                {orderedItems.length > 0 ? '点击素材插入 @引用' : '点击 + 添加画布素材 · 输入 @ 引用'}
            </span>
        </div>
    );
};

export const AspectRatioWireframe: React.FC<{
    ratio: string;
    isDark: boolean;
    active?: boolean;
    size?: number;
}> = ({ ratio, isDark, active = false, size = 14 }) => {
    if (ratio === 'adaptive' || ratio === 'auto') {
        return (
            <Icons.Scan
                size={size}
                className={active ? 'text-lime-400' : (isDark ? 'text-zinc-400' : 'text-gray-500')}
            />
        );
    }

    let w = size - 2;
    let h = size - 2;
    const [rw, rh] = String(ratio || '1:1').split(':').map(Number);
    if (!Number.isNaN(rw) && !Number.isNaN(rh) && rw > 0 && rh > 0) {
        if (rw >= rh) {
            w = size;
            h = Math.max(5, Math.round(size * (rh / rw)));
        } else {
            h = size;
            w = Math.max(5, Math.round(size * (rw / rh)));
        }
    }

    const borderColor = active
        ? (isDark ? 'border-lime-400' : 'border-lime-600')
        : (isDark ? 'border-zinc-400' : 'border-gray-500');

    return (
        <div className="flex items-center justify-center shrink-0" style={{ width: size, height: size }}>
            <div style={{ width: w, height: h }} className={`border-[1.5px] rounded-[2px] transition-all duration-200 ease-out ${borderColor}`} />
        </div>
    );
};

const formatRatioLabel = (ratio: string): string => (ratio === 'adaptive' || ratio === 'auto' ? '自适应' : ratio);

const formatResolutionLabel = (res: string): string => {
    const normalized = String(res || '').trim();
    if (normalized.toLowerCase() === '4k') return '4K';
    if (normalized.toLowerCase() === '2k') return '2K';
    if (normalized.toLowerCase() === '1k') return '1K';
    return normalized;
};

const QUALITY_LABELS: Record<string, string> = {
    low: '低',
    medium: '中',
    high: '高',
};

const renderRatioGrid = (
    ratios: string[],
    selectedRatio: string,
    disabledRatios: string[],
    onSelect: (ratio: string) => void,
    isDark: boolean,
    maxHeightClass?: string
) => {
    const adaptiveRatio = ratios.find((r) => r === 'adaptive' || r === 'auto');
    const hasAdaptive = !!adaptiveRatio;
    const regularRatios = adaptiveRatio ? ratios.filter((r) => r !== adaptiveRatio) : ratios;
    const isAdaptiveSelected = !!adaptiveRatio && selectedRatio === adaptiveRatio;
    const isAdaptiveDisabled = !!adaptiveRatio && disabledRatios.includes(adaptiveRatio);

    const trayBg = isDark ? 'bg-[#17171A] border-white/[0.06]' : 'bg-gray-100/80 border-gray-200/80';
    const cardSelected = isDark
        ? 'bg-[#2E2E34] text-white border-white/[0.12] shadow-sm'
        : 'bg-white text-gray-900 border-gray-300 shadow-sm';
    const cardNormal = isDark
        ? 'text-zinc-400 border-transparent hover:text-zinc-200 hover:bg-white/[0.04]'
        : 'text-gray-600 border-transparent hover:text-gray-900 hover:bg-white/60';

    const gridColsClass = hasAdaptive
        ? 'grid-cols-4'
        : regularRatios.length >= 7
            ? 'grid-cols-4'
            : regularRatios.length <= 2
                ? 'grid-cols-2'
                : 'grid-cols-3';

    return (
        <div
            className={`p-2 rounded-2xl border ${trayBg} ${maxHeightClass || ''}`}
            onWheel={(e) => e.stopPropagation()}
        >
            <div className={`grid ${gridColsClass} gap-1.5`}>
                {adaptiveRatio && (
                    <button
                        type="button"
                        disabled={isAdaptiveDisabled}
                        onClick={(e) => {
                            e.stopPropagation();
                            if (!isAdaptiveDisabled) onSelect(adaptiveRatio);
                        }}
                        onTouchEnd={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            if (!isAdaptiveDisabled) onSelect(adaptiveRatio);
                        }}
                        className={`row-span-2 rounded-xl border py-2.5 px-1.5 flex flex-col items-center justify-center gap-1.5 transition-all ${
                            isAdaptiveDisabled
                                ? 'opacity-35 cursor-not-allowed border-transparent'
                                : (isAdaptiveSelected ? cardSelected : cardNormal)
                        }`}
                        data-interactive="true"
                    >
                        <AspectRatioWireframe ratio={adaptiveRatio} isDark={isDark} active={isAdaptiveSelected} size={18} />
                        <span className="text-[11px] font-semibold leading-none">自适应</span>
                    </button>
                )}
                {regularRatios.map((ratio) => {
                    const isSelected = ratio === selectedRatio;
                    const isDisabled = disabledRatios.includes(ratio);
                    return (
                        <button
                            key={ratio}
                            type="button"
                            disabled={isDisabled}
                            onClick={(e) => {
                                e.stopPropagation();
                                if (!isDisabled) onSelect(ratio);
                            }}
                            onTouchEnd={(e) => {
                                e.preventDefault();
                                e.stopPropagation();
                                if (!isDisabled) onSelect(ratio);
                            }}
                            className={`rounded-xl border py-2.5 px-1.5 flex flex-col items-center justify-center gap-1.5 transition-all ${
                                isDisabled
                                    ? 'opacity-35 cursor-not-allowed border-transparent'
                                    : (isSelected ? cardSelected : cardNormal)
                            }`}
                            data-interactive="true"
                        >
                            <AspectRatioWireframe ratio={ratio} isDark={isDark} active={isSelected} size={16} />
                            <span className="text-[11px] font-semibold tabular-nums leading-none">{ratio}</span>
                        </button>
                    );
                })}
            </div>
        </div>
    );
};

export interface VideoParamsPopoverProps {
    aspectRatio: string;
    ratioOptions: string[];
    disabledRatios: string[];
    onRatioChange: (ratio: string) => void;
    duration: string;
    durOptions: string[];
    disabledDurations: string[];
    onDurationChange: (duration: string) => void;
    resolution: string;
    resOptions: string[];
    disabledRes: string[];
    onResolutionChange: (resolution: string) => void;
    isOpen: boolean;
    onToggle: () => void;
    onClose: () => void;
    isDark: boolean;
}

export const VideoParamsPopover: React.FC<VideoParamsPopoverProps> = ({
    aspectRatio,
    ratioOptions,
    disabledRatios,
    onRatioChange,
    duration,
    durOptions,
    disabledDurations,
    onDurationChange,
    resolution,
    resOptions,
    disabledRes,
    onResolutionChange,
    isOpen,
    onToggle,
    onClose,
    isDark,
}) => {
    const containerRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        if (!isOpen) return;
        const handleClickOutside = (event: MouseEvent) => {
            if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
                onClose();
            }
        };
        document.addEventListener('mousedown', handleClickOutside, true);
        return () => document.removeEventListener('mousedown', handleClickOutside, true);
    }, [isOpen, onClose]);

    const enabledNumericDurations = useMemo(() => {
        return durOptions
            .filter((d) => !disabledDurations.includes(d))
            .map((d) => ({ raw: d, sec: parseInt(d, 10) }))
            .filter((item) => Number.isFinite(item.sec))
            .sort((a, b) => a.sec - b.sec);
    }, [durOptions, disabledDurations]);

    const useDurationSlider = durOptions.length > 4 && enabledNumericDurations.length > 1;
    const minSec = enabledNumericDurations[0]?.sec ?? 4;
    const maxSec = enabledNumericDurations[enabledNumericDurations.length - 1]?.sec ?? 15;
    const parsedDuration = parseInt(String(duration || ''), 10);
    const currentSec = Number.isFinite(parsedDuration)
        ? Math.min(maxSec, Math.max(minSec, parsedDuration))
        : minSec;
    const sliderPercent = maxSec > minSec ? ((currentSec - minSec) / (maxSec - minSec)) * 100 : 0;

    const triggerClass = isDark
        ? `text-zinc-200 hover:bg-white/[0.06] ${isOpen ? 'bg-white/[0.10] text-white' : ''}`
        : `text-gray-800 hover:bg-black/[0.05] ${isOpen ? 'bg-black/[0.08] text-gray-900' : ''}`;

    const popoverBg = isDark
        ? 'bg-[#202023] border-white/[0.10] shadow-[0_24px_64px_rgba(0,0,0,0.72)]'
        : 'bg-white border-gray-200 shadow-[0_24px_64px_rgba(0,0,0,0.16)]';

    const labelClass = `text-xs font-medium ${isDark ? 'text-zinc-400' : 'text-gray-500'}`;
    const trayBg = isDark ? 'bg-[#17171A] border-white/[0.06]' : 'bg-gray-100/80 border-gray-200/80';
    const segSelected = isDark ? 'bg-[#2E2E34] text-white shadow-sm' : 'bg-white text-gray-900 shadow-sm';
    const segNormal = isDark ? 'text-zinc-400 hover:text-zinc-200' : 'text-gray-500 hover:text-gray-900';

    return (
        <div className="relative flex items-center" ref={containerRef} data-interactive="true">
            <button
                type="button"
                onClick={(e) => {
                    e.stopPropagation();
                    onToggle();
                }}
                onMouseDown={stopPropagationUnlessMiddleButton}
                onTouchStart={(e) => e.stopPropagation()}
                onTouchEnd={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    onToggle();
                }}
                className={`h-11 px-3 rounded-xl flex items-center gap-2.5 transition-all cursor-pointer ${triggerClass}`}
                data-interactive="true"
            >
                <AspectRatioWireframe ratio={aspectRatio} isDark={isDark} active={isOpen} size={18} />
                <span className="text-[15px] font-medium leading-none tabular-nums whitespace-nowrap">
                    {formatRatioLabel(aspectRatio)} · {duration} · {formatResolutionLabel(resolution)}
                </span>
            </button>

            {isOpen && (
                <div
                    className={`absolute bottom-full mb-3 left-0 w-[368px] max-w-[calc(100vw-32px)] rounded-[20px] border p-4 space-y-4 z-[110] animate-in fade-in slide-in-from-bottom-2 duration-150 ${popoverBg}`}
                    onMouseDown={stopPropagationUnlessMiddleButton}
                    onTouchStart={(e) => e.stopPropagation()}
                    onWheel={(e) => e.stopPropagation()}
                    data-interactive="true"
                >
                    {/* Ratio */}
                    <div className="space-y-2">
                        <div className={labelClass}>比例</div>
                        {renderRatioGrid(ratioOptions, aspectRatio, disabledRatios, onRatioChange, isDark)}
                    </div>

                    {/* Duration */}
                    <div className="space-y-2">
                        <div className="flex items-center justify-between">
                            <span className={labelClass}>时长</span>
                            {useDurationSlider && (
                                <span className={`text-[11px] tabular-nums ${isDark ? 'text-zinc-500' : 'text-gray-400'}`}>
                                    {minSec}s – {maxSec}s
                                </span>
                            )}
                        </div>
                        {useDurationSlider ? (
                            <div
                                className={`relative h-11 rounded-xl border overflow-hidden select-none ${trayBg}`}
                                onMouseDown={(e) => e.stopPropagation()}
                                onPointerDown={(e) => e.stopPropagation()}
                                onTouchStart={(e) => e.stopPropagation()}
                                data-interactive="true"
                            >
                                <div
                                    className={`absolute inset-y-0 left-0 transition-[width] duration-75 ${isDark ? 'bg-[#2E2E34]' : 'bg-lime-500/15'}`}
                                    style={{ width: `${Math.max(4, sliderPercent)}%` }}
                                />
                                <div
                                    className={`absolute top-2 bottom-2 w-[3px] rounded-full transition-[left] duration-75 ${isDark ? 'bg-white shadow-[0_0_8px_rgba(255,255,255,0.45)]' : 'bg-lime-600'}`}
                                    style={{ left: `calc(${sliderPercent}% - ${sliderPercent > 92 ? 6 : sliderPercent < 6 ? -2 : 1}px)` }}
                                />
                                <div className="relative z-10 h-full px-3.5 flex items-center justify-between pointer-events-none">
                                    <span className={`text-[13px] font-bold tabular-nums ${isDark ? 'text-white' : 'text-gray-900'}`}>
                                        {currentSec}s
                                    </span>
                                </div>
                                <input
                                    type="range"
                                    min={minSec}
                                    max={maxSec}
                                    step={1}
                                    value={currentSec}
                                    onChange={(e) => {
                                        const nextSec = Number(e.target.value);
                                        const matched = enabledNumericDurations.reduce((best, item) =>
                                            Math.abs(item.sec - nextSec) < Math.abs(best.sec - nextSec) ? item : best
                                        , enabledNumericDurations[0]);
                                        if (matched) onDurationChange(matched.raw);
                                    }}
                                    onMouseDown={(e) => e.stopPropagation()}
                                    onPointerDown={(e) => e.stopPropagation()}
                                    onTouchStart={(e) => e.stopPropagation()}
                                    className="absolute inset-0 w-full h-full opacity-0 cursor-ew-resize z-20"
                                    aria-label="选择视频时长"
                                    data-interactive="true"
                                />
                            </div>
                        ) : (
                            <div className={`flex gap-1 p-1 rounded-xl border ${trayBg}`}>
                                {durOptions.map((d) => {
                                    const isSelected = d === duration;
                                    const isDisabled = disabledDurations.includes(d);
                                    return (
                                        <button
                                            key={d}
                                            type="button"
                                            disabled={isDisabled}
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                if (!isDisabled) onDurationChange(d);
                                            }}
                                            onTouchEnd={(e) => {
                                                e.preventDefault();
                                                e.stopPropagation();
                                                if (!isDisabled) onDurationChange(d);
                                            }}
                                            className={`flex-1 h-9 rounded-lg text-xs font-semibold tabular-nums transition-all ${
                                                isDisabled
                                                    ? 'opacity-35 cursor-not-allowed'
                                                    : (isSelected ? segSelected : segNormal)
                                            }`}
                                            data-interactive="true"
                                        >
                                            {d}
                                        </button>
                                    );
                                })}
                            </div>
                        )}
                    </div>

                    {/* Resolution */}
                    <div className="space-y-2">
                        <div className={labelClass}>分辨率</div>
                        <div className={`flex gap-1 p-1 rounded-xl border ${trayBg}`}>
                            {resOptions.map((res) => {
                                const isSelected = res === resolution;
                                const isDisabled = disabledRes.includes(res);
                                return (
                                    <button
                                        key={res}
                                        type="button"
                                        disabled={isDisabled}
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            if (!isDisabled) onResolutionChange(res);
                                        }}
                                        onTouchEnd={(e) => {
                                            e.preventDefault();
                                            e.stopPropagation();
                                            if (!isDisabled) onResolutionChange(res);
                                        }}
                                        className={`flex-1 h-9 rounded-lg text-xs font-semibold transition-all ${
                                            isDisabled
                                                ? 'opacity-35 cursor-not-allowed'
                                                : (isSelected ? segSelected : segNormal)
                                        }`}
                                        data-interactive="true"
                                    >
                                        {formatResolutionLabel(res)}
                                    </button>
                                );
                            })}
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

export interface ImageParamsPopoverProps {
    aspectRatio: string;
    supportedRatios: string[];
    onRatioChange: (ratio: string) => void;
    resolution: string;
    supportedResolutions: string[];
    onResolutionChange: (resolution: string) => void;
    quality?: string;
    qualityOptions: string[];
    onQualityChange: (quality: string) => void;
    isOpen: boolean;
    onToggle: () => void;
    onClose: () => void;
    isDark: boolean;
}

const IMAGE_RES_SCALE = ['1k', '2k', '4k'];

export const ImageParamsPopover: React.FC<ImageParamsPopoverProps> = ({
    aspectRatio,
    supportedRatios,
    onRatioChange,
    resolution,
    supportedResolutions,
    onResolutionChange,
    quality,
    qualityOptions,
    onQualityChange,
    isOpen,
    onToggle,
    onClose,
    isDark,
}) => {
    const containerRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        if (!isOpen) return;
        const handleClickOutside = (event: MouseEvent) => {
            if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
                onClose();
            }
        };
        document.addEventListener('mousedown', handleClickOutside, true);
        return () => document.removeEventListener('mousedown', handleClickOutside, true);
    }, [isOpen, onClose]);

    const resChoices = useMemo(() => {
        const merged = Array.from(new Set([...IMAGE_RES_SCALE, ...supportedResolutions]));
        return merged;
    }, [supportedResolutions]);

    const summaryParts = [
        aspectRatio,
        ...(qualityOptions.length > 0 ? [QUALITY_LABELS[quality || 'medium'] || quality || '中'] : []),
        formatResolutionLabel(resolution),
    ];

    const triggerClass = isDark
        ? `text-zinc-200 hover:bg-white/[0.06] ${isOpen ? 'bg-white/[0.10] text-white' : ''}`
        : `text-gray-800 hover:bg-black/[0.05] ${isOpen ? 'bg-black/[0.08] text-gray-900' : ''}`;

    const popoverBg = isDark
        ? 'bg-[#202023] border-white/[0.10] shadow-[0_24px_64px_rgba(0,0,0,0.72)]'
        : 'bg-white border-gray-200 shadow-[0_24px_64px_rgba(0,0,0,0.16)]';

    const labelClass = `text-xs font-medium ${isDark ? 'text-zinc-400' : 'text-gray-500'}`;
    const trayBg = isDark ? 'bg-[#17171A] border-white/[0.06]' : 'bg-gray-100/80 border-gray-200/80';
    const segSelected = isDark ? 'bg-[#2E2E34] text-white shadow-sm' : 'bg-white text-gray-900 shadow-sm';
    const segNormal = isDark ? 'text-zinc-400 hover:text-zinc-200' : 'text-gray-500 hover:text-gray-900';

    return (
        <div className="relative flex items-center" ref={containerRef} data-interactive="true">
            <button
                type="button"
                onClick={(e) => {
                    e.stopPropagation();
                    onToggle();
                }}
                onMouseDown={stopPropagationUnlessMiddleButton}
                onTouchStart={(e) => e.stopPropagation()}
                onTouchEnd={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    onToggle();
                }}
                className={`h-11 px-3 rounded-xl flex items-center gap-2.5 transition-all cursor-pointer ${triggerClass}`}
                data-interactive="true"
            >
                <AspectRatioWireframe ratio={aspectRatio} isDark={isDark} active={isOpen} size={18} />
                <span className="text-[15px] font-medium leading-none tabular-nums whitespace-nowrap">
                    {summaryParts.join(' · ')}
                </span>
            </button>

            {isOpen && (
                <div
                    className={`absolute bottom-full mb-3 left-0 w-[368px] max-w-[calc(100vw-32px)] rounded-[20px] border p-4 space-y-4 z-[110] animate-in fade-in slide-in-from-bottom-2 duration-150 ${popoverBg}`}
                    onMouseDown={stopPropagationUnlessMiddleButton}
                    onTouchStart={(e) => e.stopPropagation()}
                    onWheel={(e) => e.stopPropagation()}
                    data-interactive="true"
                >
                    {/* Resolution */}
                    <div className="space-y-2">
                        <div className={labelClass}>画质</div>
                        <div className={`flex gap-1 p-1 rounded-xl border ${trayBg}`}>
                            {resChoices.map((res) => {
                                const isSelected = res === resolution;
                                const isDisabled = !supportedResolutions.includes(res);
                                return (
                                    <button
                                        key={res}
                                        type="button"
                                        disabled={isDisabled}
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            if (!isDisabled) onResolutionChange(res);
                                        }}
                                        onTouchEnd={(e) => {
                                            e.preventDefault();
                                            e.stopPropagation();
                                            if (!isDisabled) onResolutionChange(res);
                                        }}
                                        className={`flex-1 h-9 rounded-lg text-xs font-semibold transition-all ${
                                            isDisabled
                                                ? 'opacity-35 cursor-not-allowed'
                                                : (isSelected ? segSelected : segNormal)
                                        }`}
                                        data-interactive="true"
                                    >
                                        {formatResolutionLabel(res)}
                                    </button>
                                );
                            })}
                        </div>
                    </div>

                    {/* Quality (when supported) */}
                    {qualityOptions.length > 0 && (
                        <div className="space-y-2">
                            <div className={labelClass}>精细度</div>
                            <div className={`flex gap-1 p-1 rounded-xl border ${trayBg}`}>
                                {qualityOptions.map((q) => {
                                    const isSelected = (quality || 'medium') === q;
                                    return (
                                        <button
                                            key={q}
                                            type="button"
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                onQualityChange(q);
                                            }}
                                            onTouchEnd={(e) => {
                                                e.preventDefault();
                                                e.stopPropagation();
                                                onQualityChange(q);
                                            }}
                                            className={`flex-1 h-9 rounded-lg text-xs font-semibold transition-all ${
                                                isSelected ? segSelected : segNormal
                                            }`}
                                            data-interactive="true"
                                        >
                                            {QUALITY_LABELS[q] || q}
                                        </button>
                                    );
                                })}
                            </div>
                        </div>
                    )}

                    {/* Ratio */}
                    <div className="space-y-2">
                        <div className={labelClass}>比例</div>
                        {renderRatioGrid(
                            supportedRatios,
                            aspectRatio,
                            [],
                            onRatioChange,
                            isDark,
                            supportedRatios.length > 8 ? 'max-h-[196px] overflow-y-auto custom-scrollbar' : undefined
                        )}
                    </div>
                </div>
            )}
        </div>
    );
};

export interface BatchCountPopoverProps {
    count: number;
    onChange: (count: number) => void;
    isOpen: boolean;
    onToggle: () => void;
    onClose: () => void;
    isDark: boolean;
}

export const BatchCountPopover: React.FC<BatchCountPopoverProps> = ({
    count,
    onChange,
    isOpen,
    onToggle,
    onClose,
    isDark,
}) => {
    const containerRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        if (!isOpen) return;
        const handleClickOutside = (event: MouseEvent) => {
            if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
                onClose();
            }
        };
        document.addEventListener('mousedown', handleClickOutside, true);
        return () => document.removeEventListener('mousedown', handleClickOutside, true);
    }, [isOpen, onClose]);

    const triggerClass = isDark
        ? `hover:bg-white/[0.06] text-zinc-300 ${isOpen ? 'bg-white/[0.10] text-white' : ''}`
        : `hover:bg-black/[0.05] text-gray-700 ${isOpen ? 'bg-black/[0.08] text-gray-900' : ''}`;

    const popoverBg = isDark
        ? 'bg-[#202023] border-white/[0.10] shadow-[0_18px_44px_rgba(0,0,0,0.65)]'
        : 'bg-white border-gray-200 shadow-[0_18px_44px_rgba(0,0,0,0.14)]';

    return (
        <div className="relative flex items-center" ref={containerRef} data-interactive="true">
            <button
                type="button"
                onClick={(e) => {
                    e.stopPropagation();
                    onToggle();
                }}
                onMouseDown={stopPropagationUnlessMiddleButton}
                onTouchStart={(e) => e.stopPropagation()}
                onTouchEnd={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    onToggle();
                }}
                title="生成数量"
                className={`h-11 px-3 rounded-xl text-[15px] font-medium leading-none tabular-nums flex items-center justify-center transition-colors cursor-pointer ${triggerClass}`}
                data-interactive="true"
            >
                {count}×
            </button>

            {isOpen && (
                <div
                    className={`absolute bottom-full mb-3 right-0 rounded-xl border p-1.5 flex flex-col gap-0.5 min-w-[76px] z-[110] animate-in fade-in slide-in-from-bottom-2 duration-150 ${popoverBg}`}
                    onMouseDown={stopPropagationUnlessMiddleButton}
                    onTouchStart={(e) => e.stopPropagation()}
                    data-interactive="true"
                >
                    {[1, 2, 3, 4].map((num) => {
                        const isSelected = num === count;
                        return (
                            <button
                                key={num}
                                type="button"
                                onClick={(e) => {
                                    e.stopPropagation();
                                    onChange(num);
                                    onClose();
                                }}
                                onTouchEnd={(e) => {
                                    e.preventDefault();
                                    e.stopPropagation();
                                    onChange(num);
                                    onClose();
                                }}
                                className={`h-8 px-3 rounded-lg text-xs font-semibold tabular-nums flex items-center justify-between gap-2 transition-colors ${
                                    isSelected
                                        ? (isDark ? 'bg-[#2E2E34] text-lime-400' : 'bg-lime-50 text-lime-600')
                                        : (isDark ? 'text-zinc-300 hover:bg-white/[0.06]' : 'text-gray-700 hover:bg-gray-100')
                                }`}
                                data-interactive="true"
                            >
                                <span>{num}×</span>
                                {isSelected && <Icons.Check size={12} />}
                            </button>
                        );
                    })}
                </div>
            )}
        </div>
    );
};
