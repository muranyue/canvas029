import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Icons } from '../../Icons';
import { BrandIcon } from '../../modelIcons';
import { MODEL_REGISTRY } from '../../../services/geminiService';

interface ModelUiMeta {
    subtitle: string;
    tags?: string[];
}

const MODEL_UI_META: Record<string, ModelUiMeta> = {
    // Video models
    'SD 2.5': { subtitle: '720p 多模态，最长 30 秒，支持 30 图/10 视频/10 音频', tags: ['4-30s', '多模态'] },
    'SD 2.5 Fast': { subtitle: '480p/720p 极速出片，10 图/5 视频/5 音频', tags: ['4-30s', '高性价比'] },
    'SD 2.0 Pro': { subtitle: '1080p 旗舰多模态，支持资产库与首尾帧', tags: ['4-15s', '1080p'] },
    'SD 2.0 Fast': { subtitle: '更快更省的 Seedance 2.0 版本', tags: ['4-15s', '多模态'] },
    'Jmeng 3.5': { subtitle: 'Doubao Seedance 1.5 Pro，支持首尾帧', tags: ['5-10s', '首尾帧'] },
    'HappyWan': { subtitle: '480p/720p/1080p，50 图/10 视频/10 音频，支持首尾帧', tags: ['4-45s', '多模态'] },
    'HappyWan Prime': { subtitle: '720p 固定规格，支持 50 图/10 视频/10 音频', tags: ['4-45s', '多模态'] },
    'Wan2.6': { subtitle: '阿里万相 2.6，720p/1080p 图生视频', tags: ['5-10s', '1080p'] },
    'Wan2.5': { subtitle: '阿里万相 2.5，稳定高画质图生视频', tags: ['5-10s'] },
    'Kling O1 Std': { subtitle: '可灵 O1 标准版，1080p 首尾帧视频生成', tags: ['5-10s', '1080p'] },
    'Kling O1 Pro': { subtitle: '可灵 O1 专业版，1080p 强运动一致性', tags: ['5-10s', '1080p'] },
    'Kling 2.6 ProNS': { subtitle: '可灵 2.6 专业版（无声），支持提示词增强', tags: ['5-10s'] },
    'Kling 2.6 ProYS': { subtitle: '可灵 2.6 专业版（有声），支持原生音效', tags: ['5-10s', '有声'] },
    'Kling 2.5 Std': { subtitle: '可灵 2.5 Turbo 标准版', tags: ['5-10s'] },
    'Kling 2.5 Pro': { subtitle: '可灵 2.5 Turbo 专业版，细节表现更佳', tags: ['5-10s'] },
    'Minmax H3': { subtitle: '海螺 H3 多模态工作流，支持参考图与音频', tags: ['3-15s', '多模态'] },
    'Hailuo 2.0': { subtitle: '海螺 2.0，支持 768p/1080p 首尾帧', tags: ['6s', '首尾帧'] },
    'Hailuo 2.3': { subtitle: '海螺 2.3，动态物理表现升级', tags: ['6s', '首尾帧'] },
    'Veo 3.1 Fast': { subtitle: 'Google Veo 3.1 快速版，支持 4K 与首尾帧', tags: ['8s', '4K'] },
    'Veo 3.1 Pro': { subtitle: 'Google Veo 3.1 专业版，电影级画面质感', tags: ['8s', '4K'] },
    'omni-flash': { subtitle: 'Veo Omni Flash，快速多图首尾帧生成', tags: ['8s', '4K'] },
    'Vidu Q3': { subtitle: 'Vidu Q3，支持 1-16 秒与多图主体参考', tags: ['1-16s'] },
    'Vidu Q3 Pro': { subtitle: 'Vidu Q3 专业版，复杂动作与人物一致性', tags: ['1-16s', '1080p'] },
    'Vidu Q3 Turbo': { subtitle: 'Vidu Q3 极速版，低延迟出片', tags: ['1-16s'] },
    'Vidu Q2 Pro': { subtitle: 'Vidu Q2 专业版，支持 1-10 秒参考生成', tags: ['1-10s'] },
    'Vidu Q2 Turbo': { subtitle: 'Vidu Q2 极速版，适合快速试镜', tags: ['1-10s'] },
    'Sora 2': { subtitle: 'OpenAI Sora 2，支持 10s/15s 长镜头生成', tags: ['10-15s', '1080p'] },
    'Grok video 3': { subtitle: 'xAI Grok Video 3，支持最多 8 图参考', tags: ['6-10s', '多图'] },
    // Image models
    'BananaPro': { subtitle: 'Gemini 3 Pro 高画质图像生成，最高 4K', tags: ['4K', '多比例'] },
    'Banana Pro Edit': { subtitle: '异步图像编辑与多图融合，支持 4K', tags: ['4K', '编辑'] },
    'Banana 2': { subtitle: 'Gemini 3.1 Flash，支持 1:4/8:1 等超宽比例', tags: ['4K', '超宽比'] },
    'Banana': { subtitle: 'Gemini 2.5 Flash 极速生图', tags: ['1K', '快速'] },
    'GPT Image 2': { subtitle: 'OpenAI 图像生成与编辑，支持精细度调节', tags: ['4K', '编辑'] },
    'GPT Image 2.5 Flare': { subtitle: 'GPT Image 2.5 Flare，光影细节增强', tags: ['4K', '编辑'] },
    'GPT Image 2.5 Sunburst': { subtitle: 'GPT Image 2.5 Sunburst，高对比质感渲染', tags: ['4K', '编辑'] },
    'GPT Image 2.6 Flare': { subtitle: 'GPT Image 2.6 Flare，全新版本光影表现', tags: ['4K', '编辑'] },
    'GPT Image 2.6 Sunburst': { subtitle: 'GPT Image 2.6 Sunburst，全新色彩层次', tags: ['4K', '编辑'] },
    'Jmeng 4.5': { subtitle: '即梦 Seedream 4.5，2K/4K 高清直出', tags: ['2K/4K'] },
    'Jmeng 4': { subtitle: '即梦 Seedream 4.0，2K/4K 风格稳定', tags: ['2K/4K'] },
    'Zimage': { subtitle: '通义万相 Z-Image Turbo，极速写实人像', tags: ['1K', '极速'] },
    'Qwenedit': { subtitle: 'Qwen Image Edit，精准指令图像编辑', tags: ['1K', '编辑'] },
    'Flux2': { subtitle: 'Flux Kontext Pro，专业级构图与光影控制', tags: ['2K'] },
    'Midjourney': { subtitle: 'Midjourney 风格化艺术生图', tags: ['艺术'] },
};

const getModelCategory = (modelKey: string, category: 'IMAGE' | 'VIDEO'): string => {
    const lower = modelKey.toLowerCase();
    if (category === 'VIDEO') {
        if (lower.startsWith('sd 2.') || lower.includes('jmeng') || lower.includes('seedance') || lower.includes('doubao')) return '字节';
        if (lower.includes('happywan') || lower.includes('wan')) return '阿里';
        if (lower.includes('kling') || modelKey.includes('可灵')) return '可灵';
        if (lower.includes('minimax') || lower.includes('minmax') || lower.includes('hailuo') || modelKey.includes('海螺')) return 'MiniMax';
        if (lower.includes('veo') || lower === 'omni-flash' || lower.includes('gemini')) return 'Google';
        if (lower.includes('vidu')) return 'Vidu';
        if (lower.includes('sora')) return 'OpenAI';
        if (lower.includes('grok')) return 'xAI';
        return '其他';
    }
    if (lower.includes('banana') || lower.includes('gemini')) return 'Google';
    if (lower.includes('gpt')) return 'OpenAI';
    if (lower.includes('jmeng') || lower.includes('seedream') || lower.includes('doubao')) return '字节';
    if (lower.includes('zimage') || lower.includes('qwen')) return '阿里';
    if (lower.includes('flux')) return 'SiliconFlow';
    if (lower.includes('midjourney') || lower.includes('mj')) return 'Midjourney';
    return '其他';
};

const VIDEO_CATEGORY_ORDER = ['全部', '字节', '阿里', '可灵', 'MiniMax', 'Google', 'Vidu', 'OpenAI', 'xAI', '其他'];
const IMAGE_CATEGORY_ORDER = ['全部', 'Google', 'OpenAI', '字节', '阿里', 'SiliconFlow', 'Midjourney', '其他'];

const stopPropagationUnlessMiddleButton = (e: React.MouseEvent<HTMLElement>) => {
    if (e.button !== 1) {
        e.stopPropagation();
    }
};

export interface ModelPickerPopoverProps {
    category: 'IMAGE' | 'VIDEO';
    models: string[];
    value: string;
    onChange: (model: string) => void;
    isOpen: boolean;
    onToggle: () => void;
    onClose: () => void;
    isDark: boolean;
    configStatusMap?: Record<string, boolean>;
}

export const ModelPickerPopover: React.FC<ModelPickerPopoverProps> = ({
    category,
    models,
    value,
    onChange,
    isOpen,
    onToggle,
    onClose,
    isDark,
    configStatusMap = {},
}) => {
    const containerRef = useRef<HTMLDivElement>(null);
    const searchInputRef = useRef<HTMLInputElement>(null);
    const [searchQuery, setSearchQuery] = useState('');
    const [activeCategory, setActiveCategory] = useState<string>('全部');

    useEffect(() => {
        if (!isOpen) {
            setSearchQuery('');
            return;
        }
        const initialCategory = getModelCategory(value, category);
        setActiveCategory(initialCategory || '全部');
        const timer = window.setTimeout(() => {
            searchInputRef.current?.focus();
        }, 20);
        return () => window.clearTimeout(timer);
    }, [isOpen, value, category]);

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

    const categoryData = useMemo(() => {
        const order = category === 'VIDEO' ? VIDEO_CATEGORY_ORDER : IMAGE_CATEGORY_ORDER;
        const map: Record<string, string[]> = { '全部': [...models] };
        for (const m of models) {
            const cat = getModelCategory(m, category);
            if (!map[cat]) map[cat] = [];
            map[cat].push(m);
        }
        return order
            .filter((label) => label === '全部' || (map[label] && map[label].length > 0))
            .map((label) => ({
                label,
                items: map[label] || [],
                hasConfigured: (map[label] || []).some((m) => !!configStatusMap[m]),
            }));
    }, [category, configStatusMap, models]);

    const filteredModels = useMemo(() => {
        const q = searchQuery.trim().toLowerCase();
        if (q) {
            return models.filter((m) => {
                const meta = MODEL_UI_META[m];
                const regId = MODEL_REGISTRY[m]?.id || '';
                const regName = MODEL_REGISTRY[m]?.name || '';
                const cat = getModelCategory(m, category);
                return [m, regId, regName, cat, meta?.subtitle || '', ...(meta?.tags || [])]
                    .some((field) => field.toLowerCase().includes(q));
            });
        }
        const matchedCat = categoryData.find((c) => c.label === activeCategory);
        return matchedCat ? matchedCat.items : models;
    }, [activeCategory, category, categoryData, models, searchQuery]);

    const isSelectedConfigured = !!configStatusMap[value];

    const triggerClass = isDark
        ? `text-zinc-100 hover:bg-white/[0.06] ${isOpen ? 'bg-white/[0.10]' : ''}`
        : `text-gray-800 hover:bg-black/[0.05] ${isOpen ? 'bg-black/[0.08]' : ''}`;

    const popoverBg = isDark
        ? 'bg-[#202023] border-white/[0.10] shadow-[0_24px_64px_rgba(0,0,0,0.72)]'
        : 'bg-white border-gray-200 shadow-[0_24px_64px_rgba(0,0,0,0.16)]';

    const borderSubtle = isDark ? 'border-white/[0.07]' : 'border-gray-100';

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
                className={`h-11 px-3 rounded-xl flex items-center gap-2.5 transition-all max-w-[260px] cursor-pointer ${triggerClass}`}
                title={value}
                data-interactive="true"
            >
                <BrandIcon
                    label={value}
                    size={20}
                    mode="model"
                    fallbackIcon={Icons.Database}
                    whiteOnDark={isDark}
                    className="shrink-0 opacity-95"
                />
                <span className="text-[15px] font-medium leading-none truncate">{value}</span>
                {!isSelectedConfigured && (
                    <span className="w-1.5 h-1.5 rounded-full bg-amber-400 shrink-0" title="未配置 API Key" />
                )}
                <Icons.ChevronRight
                    size={14}
                    className={`shrink-0 transition-transform duration-150 ${isOpen ? '-rotate-90 text-lime-400' : 'rotate-90 opacity-50'}`}
                />
            </button>

            {isOpen && (
                <div
                    className={`absolute bottom-full mb-3 left-0 w-[560px] max-w-[calc(100vw-32px)] rounded-[20px] border overflow-hidden z-[110] animate-in fade-in slide-in-from-bottom-2 duration-150 ${popoverBg}`}
                    onMouseDown={stopPropagationUnlessMiddleButton}
                    onTouchStart={(e) => e.stopPropagation()}
                    onWheel={(e) => e.stopPropagation()}
                    data-interactive="true"
                >
                    {/* Search Bar */}
                    <div className={`px-4 py-3 border-b flex items-center gap-2.5 ${borderSubtle} ${isDark ? 'bg-[#19191C]' : 'bg-gray-50/70'}`}>
                        <Icons.Search size={15} className={isDark ? 'text-zinc-500 shrink-0' : 'text-gray-400 shrink-0'} />
                        <input
                            ref={searchInputRef}
                            type="text"
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                            onKeyDown={(e) => {
                                e.stopPropagation();
                                if (e.key === 'Escape') {
                                    onClose();
                                }
                            }}
                            onMouseDown={(e) => e.stopPropagation()}
                            onTouchStart={(e) => e.stopPropagation()}
                            placeholder="搜索模型名称或特性..."
                            className={`w-full bg-transparent text-[13px] outline-none ${isDark ? 'text-zinc-100 placeholder-zinc-500' : 'text-gray-900 placeholder-gray-400'}`}
                            data-interactive="true"
                        />
                        {searchQuery && (
                            <button
                                type="button"
                                onClick={(e) => {
                                    e.stopPropagation();
                                    setSearchQuery('');
                                    searchInputRef.current?.focus();
                                }}
                                className={`p-1 rounded transition-colors ${isDark ? 'text-zinc-500 hover:text-zinc-200' : 'text-gray-400 hover:text-gray-700'}`}
                                data-interactive="true"
                            >
                                <Icons.X size={13} />
                            </button>
                        )}
                    </div>

                    {/* Two-Column Body */}
                    <div className="flex h-[350px]">
                        {/* Left Category Sidebar */}
                        <div
                            className={`w-[144px] shrink-0 border-r py-2.5 px-2 space-y-1 overflow-y-auto custom-scrollbar ${borderSubtle} ${isDark ? 'bg-[#1A1A1D]/70' : 'bg-gray-50/40'}`}
                            onWheel={(e) => e.stopPropagation()}
                        >
                            {categoryData.map((cat) => {
                                const isActive = !searchQuery.trim() && activeCategory === cat.label;
                                return (
                                    <button
                                        key={cat.label}
                                        type="button"
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            setSearchQuery('');
                                            setActiveCategory(cat.label);
                                        }}
                                        onTouchEnd={(e) => {
                                            e.preventDefault();
                                            e.stopPropagation();
                                            setSearchQuery('');
                                            setActiveCategory(cat.label);
                                        }}
                                        className={`w-full px-3 py-2 rounded-xl text-[13px] font-medium flex items-center justify-between transition-colors border-l-2 ${
                                            isActive
                                                ? (isDark
                                                    ? 'bg-white/[0.08] text-white border-lime-400'
                                                    : 'bg-lime-50 text-lime-700 border-lime-500 font-semibold')
                                                : (isDark
                                                    ? 'border-transparent text-zinc-400 hover:text-zinc-200 hover:bg-white/[0.04]'
                                                    : 'border-transparent text-gray-500 hover:text-gray-900 hover:bg-gray-100')
                                        }`}
                                        data-interactive="true"
                                    >
                                        <span className="flex items-center gap-1.5 truncate">
                                            <span className="truncate">{cat.label}</span>
                                            {cat.hasConfigured && (
                                                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0" />
                                            )}
                                        </span>
                                        <span className={`text-[11px] tabular-nums ${isActive ? (isDark ? 'text-zinc-300' : 'text-lime-600') : (isDark ? 'text-zinc-600' : 'text-gray-400')}`}>
                                            {cat.items.length}
                                        </span>
                                    </button>
                                );
                            })}
                        </div>

                        {/* Right Model Cards */}
                        <div
                            className="flex-1 overflow-y-auto custom-scrollbar p-2.5 space-y-2"
                            onWheel={(e) => e.stopPropagation()}
                        >
                            {filteredModels.length > 0 ? (
                                filteredModels.map((modelKey) => {
                                    const isSelected = modelKey === value;
                                    const isConfigured = !!configStatusMap[modelKey];
                                    const meta = MODEL_UI_META[modelKey];
                                    const subtitle = meta?.subtitle || MODEL_REGISTRY[modelKey]?.id || 'Custom model';
                                    const tags = meta?.tags || [];

                                    return (
                                        <button
                                            key={modelKey}
                                            type="button"
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                onChange(modelKey);
                                                onClose();
                                            }}
                                            onTouchEnd={(e) => {
                                                e.preventDefault();
                                                e.stopPropagation();
                                                onChange(modelKey);
                                                onClose();
                                            }}
                                            className={`w-full text-left rounded-2xl border p-3 flex items-center gap-3 transition-all cursor-pointer ${
                                                isSelected
                                                    ? (isDark
                                                        ? 'bg-[#292A2F] border-lime-500/60 shadow-[0_0_0_1px_rgba(132,204,22,0.2)]'
                                                        : 'bg-lime-50/70 border-lime-400 shadow-sm')
                                                    : (isDark
                                                        ? 'bg-[#252529]/65 border-transparent hover:bg-[#2C2C31] hover:border-white/[0.08]'
                                                        : 'bg-white border-transparent hover:bg-gray-50 hover:border-gray-200')
                                            }`}
                                            data-interactive="true"
                                        >
                                            <div className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 ${
                                                isDark ? 'bg-[#19191C] border-white/[0.08]' : 'bg-gray-50 border-gray-200'
                                            }`}>
                                                <BrandIcon
                                                    label={modelKey}
                                                    size={20}
                                                    mode="model"
                                                    fallbackIcon={Icons.Database}
                                                    whiteOnDark={isDark}
                                                />
                                            </div>
                                            <div className="min-w-0 flex-1">
                                                <div className="flex items-center gap-1.5 flex-wrap">
                                                    <span className={`text-[13.5px] font-semibold truncate ${isDark ? 'text-zinc-100' : 'text-gray-900'}`}>
                                                        {modelKey}
                                                    </span>
                                                    {tags.map((tag) => (
                                                        <span
                                                            key={tag}
                                                            className={`px-1.5 py-0.5 rounded-md text-[10px] font-semibold leading-none ${
                                                                isDark
                                                                    ? 'bg-zinc-800 text-zinc-300 border border-white/[0.08]'
                                                                    : 'bg-gray-100 text-gray-600 border border-gray-200'
                                                            }`}
                                                        >
                                                            {tag}
                                                        </span>
                                                    ))}
                                                </div>
                                                <div className={`text-[11.5px] truncate mt-0.5 ${isDark ? 'text-zinc-400' : 'text-gray-500'}`}>
                                                    {subtitle}
                                                </div>
                                            </div>
                                            <div className="flex items-center gap-2 shrink-0">
                                                {!isConfigured && (
                                                    <span className={`px-2 py-0.5 rounded-md text-[10px] font-medium ${
                                                        isDark
                                                            ? 'bg-amber-500/10 text-amber-400/90 border border-amber-500/20'
                                                            : 'bg-amber-50 text-amber-600 border border-amber-200'
                                                    }`}>
                                                        未配置
                                                    </span>
                                                )}
                                                {isSelected && (
                                                    <Icons.Check size={15} className="text-lime-400 shrink-0" />
                                                )}
                                            </div>
                                        </button>
                                    );
                                })
                            ) : (
                                <div className={`h-full flex flex-col items-center justify-center text-[13px] ${isDark ? 'text-zinc-500' : 'text-gray-400'}`}>
                                    <Icons.Search size={20} className="mb-2 opacity-40" />
                                    <span>未找到匹配的模型</span>
                                </div>
                            )}
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};
