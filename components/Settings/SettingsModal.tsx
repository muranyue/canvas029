
import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { Icons } from '../Icons';
import { MODEL_REGISTRY, getModelConfig, saveModelConfig, ModelConfig, registerCustomModel } from '../../services/geminiService';
import { BrandIcon } from '../modelIcons';
import {
    SD20_ROUTES,
    SD20_PRIMARY_MODEL_ID,
    SD20_HY_MODEL_ID,
    SD25_ROUTES,
    SD25_PRIMARY_MODEL_ID,
    SD25_MF_MODEL_ID,
    SD25_TR_MODEL_ID,
    SD25_AZ_MODEL_ID,
    SD25_FALLBACK_MODEL_ID,
    checkSD20RoutesStatus,
    checkSD25RoutesStatus,
    type SD25RouteOption,
    type SD25RouteProbeResult,
} from '../../services/mode/video/sd25';
import {
    HAPPYWAN_ROUTES,
    HAPPYWAN_PRIMARY_MODEL_ID,
    HAPPYWAN_PER_SECOND_MODEL_ID,
    HAPPYWAN_PER_SECOND_MAX_DURATION_SEC,
    HAPPYWAN_MO_MODEL_ID,
    checkHappyWanRoutesStatus,
} from '../../services/mode/video/happywan';
import {
    fetchLiveBalance,
    fetchLivePricingCatalog,
    fetchLiveSingleModelPricing,
    formatLivePricingSummary,
    type LiveBalanceResponse,
    type LiveModelPricingItem,
} from '../../services/mode/livePricing';
import { formatYuan } from '../../services/mode/video/pricing';

interface SettingsModalProps {
    isOpen: boolean;
    onClose: () => void;
    isDark: boolean;
}

// Helper to categorize models
const getProvider = (key: string, name: string): string => {
    if (key.startsWith('Custom: ')) return 'Custom Models';
    
    const lowerKey = key.toLowerCase();
    const lowerName = name.toLowerCase();
    
    // Google Gemini
    if (lowerKey.includes('banana') || lowerKey.includes('gemini') || lowerKey.includes('veo') || lowerName.includes('veo') || lowerName.includes('gemini')) return 'Google Gemini';
    
    // ByteDance (formerly Jmeng) - Jmeng 4.5, 3.5, 4
    if (lowerName.includes('jmeng') || lowerKey.includes('doubao') || lowerKey.includes('seedance') || lowerKey.includes('seedream') || lowerName.includes('seedream') || lowerKey.includes('jimeng') || lowerKey.includes('即梦') || lowerName.includes('sd 2.') || lowerKey.includes('sd 2.')) return 'ByteDance';
    
    // Vidu - Vidu Q2 Pro, Turbo
    if (lowerName.includes('vidu') || lowerKey.includes('vidu') || lowerKey.includes('q2-')) return 'Vidu';

    // MiniMax (Hailuo)
    if (lowerKey.includes('hailuo') || lowerKey.includes('minimax') || lowerKey.includes('minmax') || lowerKey.includes('海螺') || lowerName.includes('hailuo') || lowerName.includes('minimax') || lowerName.includes('minmax')) return 'MiniMax';
    
    // Kling AI
    if (lowerKey.includes('kling') || lowerKey.includes('可灵') || lowerName.includes('kling')) return 'Kling AI';
    
    // OpenAI (GPT)
    if (lowerKey.includes('gpt') || lowerName.includes('gpt')) return 'OpenAI';
    
    // Midjourney
    if (lowerKey.includes('mj') || lowerName.includes('midjourney')) return 'Midjourney';
    
    // SiliconFlow (Flux)
    if (lowerKey.includes('flux') || lowerName.includes('flux')) return 'SiliconFlow';
    
    // Alibaba Cloud (Wan, Zimage, Qwen)
    if (lowerKey.includes('wan') || lowerKey.includes('zimage') || lowerKey.includes('qwen') || lowerName.includes('wan') || lowerName.includes('zimage') || lowerName.includes('qwen')) return 'Alibaba Cloud';
    
    // xAI
    if (lowerKey.includes('grok') || lowerName.includes('grok')) return 'xAI';
    
    return 'Other';
};

export const SettingsModal: React.FC<SettingsModalProps> = ({ isOpen, onClose, isDark }) => {
    const [selectedProvider, setSelectedProvider] = useState<string>('Google Gemini');
    const [editingModelKey, setEditingModelKey] = useState<string | null>(null);
    const [configs, setConfigs] = useState<Record<string, ModelConfig>>({});
    
    // Create Model State
    const [isCreating, setIsCreating] = useState(false);
    const [newModelName, setNewModelName] = useState('');
    const [newModelId, setNewModelId] = useState('');
    const [newModelType, setNewModelType] = useState<'IMAGE' | 'VIDEO' | null>(null);

    // Refresh trigger
    const [registryTick, setRegistryTick] = useState(0);

    // Multi-route health probe state (SD 2.5 / SD 2.0)
    const [sd25RouteStatus, setSd25RouteStatus] = useState<Record<string, SD25RouteProbeResult>>({});
    const [isCheckingSd25Routes, setIsCheckingSd25Routes] = useState(false);
    const sd25ProbeSeqRef = useRef(0);
    const [livePricingMap, setLivePricingMap] = useState<Record<string, LiveModelPricingItem>>({});
    const [livePricingGroup, setLivePricingGroup] = useState<string | null>(null);
    const [liveBalance, setLiveBalance] = useState<LiveBalanceResponse | null>(null);
    const [livePricingError, setLivePricingError] = useState<string | null>(null);
    const [isCheckingLivePricing, setIsCheckingLivePricing] = useState(false);
    const liveQuerySeqRef = useRef(0);
    const configsRef = useRef<Record<string, ModelConfig>>({});
    configsRef.current = configs;

    // File Input Ref for Import
    const configInputRef = useRef<HTMLInputElement>(null);

    const buildConfigSnapshot = (): Record<string, ModelConfig> => {
        const snapshot: Record<string, ModelConfig> = {};
        Object.keys(MODEL_REGISTRY).forEach((key) => {
            const current = configs[key] || getModelConfig(key);
            snapshot[key] = {
                baseUrl: current.baseUrl || '',
                key: current.key || '',
                modelId: current.modelId || '',
                endpoint: current.endpoint || '',
                queryEndpoint: current.queryEndpoint || '',
                downloadEndpoint: current.downloadEndpoint || '',
                ...(typeof current.fallbackEnabled === 'boolean' ? { fallbackEnabled: current.fallbackEnabled } : {}),
            };
        });
        return snapshot;
    };

    const normalizeImportedConfig = (modelName: string, raw: any): ModelConfig => {
        const fallback = getModelConfig(modelName);
        return {
            baseUrl: typeof raw?.baseUrl === 'string' ? raw.baseUrl : fallback.baseUrl,
            key: typeof raw?.key === 'string' ? raw.key : fallback.key,
            modelId: typeof raw?.modelId === 'string' ? raw.modelId : fallback.modelId,
            endpoint: typeof raw?.endpoint === 'string' ? raw.endpoint : fallback.endpoint,
            queryEndpoint: typeof raw?.queryEndpoint === 'string' ? raw.queryEndpoint : (fallback.queryEndpoint || ''),
            downloadEndpoint: typeof raw?.downloadEndpoint === 'string' ? raw.downloadEndpoint : (fallback.downloadEndpoint || ''),
            ...(typeof raw?.fallbackEnabled === 'boolean' ? { fallbackEnabled: raw.fallbackEnabled } : {}),
        };
    };

    const handleCheckModelRoutes = useCallback(async (
        modelKey: 'SD 2.5' | 'SD 2.0' | 'HappyWan',
        overrideBaseUrl?: string,
        overrideKey?: string
    ) => {
        const targetRoutes: SD25RouteOption[] =
            modelKey === 'SD 2.0'
                ? SD20_ROUTES
                : modelKey === 'HappyWan'
                    ? HAPPYWAN_ROUTES
                    : SD25_ROUTES;
        const modelConfig = configsRef.current[modelKey] || getModelConfig(modelKey);
        const targetBaseUrl = overrideBaseUrl ?? modelConfig.baseUrl;
        const targetKey = overrideKey ?? modelConfig.key;
        const seq = ++sd25ProbeSeqRef.current;

        const checkingMap: Record<string, SD25RouteProbeResult> = {};
        targetRoutes.forEach((route) => {
            checkingMap[route.modelId] = {
                modelId: route.modelId,
                status: 'checking',
                message: '检测中...',
            };
        });
        setIsCheckingSd25Routes(true);
        setSd25RouteStatus(checkingMap);

        try {
            const [results, catalogRes, balanceRes] = await Promise.allSettled([
                modelKey === 'SD 2.0'
                    ? checkSD20RoutesStatus(targetBaseUrl, targetKey)
                    : modelKey === 'HappyWan'
                        ? checkHappyWanRoutesStatus(targetBaseUrl, targetKey)
                        : checkSD25RoutesStatus(targetBaseUrl, targetKey),
                targetBaseUrl && targetKey
                    ? fetchLivePricingCatalog(targetBaseUrl, targetKey, { capability: 'video', forceRefresh: true })
                    : Promise.resolve(null),
                targetBaseUrl && targetKey
                    ? fetchLiveBalance(targetBaseUrl, targetKey)
                    : Promise.resolve(null),
            ]);
            if (sd25ProbeSeqRef.current === seq) {
                if (results.status === 'fulfilled') {
                    setSd25RouteStatus(results.value);
                }
                if (catalogRes.status === 'fulfilled' && catalogRes.value) {
                    const nextMap: Record<string, LiveModelPricingItem> = {};
                    catalogRes.value.data.forEach((item) => {
                        if (item?.model) nextMap[item.model] = item;
                    });
                    setLivePricingMap((prev) => ({ ...prev, ...nextMap }));
                    setLivePricingGroup(catalogRes.value.group || null);
                    setLivePricingError(null);
                }
                if (balanceRes.status === 'fulfilled' && balanceRes.value) {
                    setLiveBalance(balanceRes.value);
                }
            }
        } finally {
            if (sd25ProbeSeqRef.current === seq) {
                setIsCheckingSd25Routes(false);
            }
        }
    }, []);

    const handleQueryLivePricing = useCallback(async (
        modelKey: string,
        overrideBaseUrl?: string,
        overrideKey?: string,
        overrideModelId?: string,
    ) => {
        const modelConfig = configsRef.current[modelKey] || getModelConfig(modelKey);
        const def = MODEL_REGISTRY[modelKey];
        const targetBaseUrl = String(overrideBaseUrl ?? modelConfig.baseUrl ?? '').trim();
        const targetKey = String(overrideKey ?? modelConfig.key ?? '').trim();
        const targetModelId = String(overrideModelId ?? modelConfig.modelId ?? def?.id ?? '').trim();
        if (!targetBaseUrl || !targetKey) {
            setLivePricingError('请先填写 Base URL 和 API Key。');
            return;
        }
        if (!targetModelId) {
            setLivePricingError('请先填写 Model ID。');
            return;
        }

        const seq = ++liveQuerySeqRef.current;
        setIsCheckingLivePricing(true);
        setLivePricingError(null);

        try {
            const [singleRes, balanceRes] = await Promise.allSettled([
                fetchLiveSingleModelPricing(targetBaseUrl, targetKey, targetModelId, {
                    capability: def?.category === 'IMAGE' ? 'image' : def?.category === 'VIDEO' ? 'video' : undefined,
                    forceRefresh: true,
                }),
                fetchLiveBalance(targetBaseUrl, targetKey),
            ]);

            if (liveQuerySeqRef.current !== seq) return;

            if (balanceRes.status === 'fulfilled' && balanceRes.value) {
                setLiveBalance(balanceRes.value);
            }

            if (singleRes.status === 'fulfilled') {
                if (singleRes.value.item) {
                    const item = singleRes.value.item;
                    setLivePricingMap((prev) => ({ ...prev, [item.model]: item }));
                    if (singleRes.value.group) setLivePricingGroup(singleRes.value.group);
                    setLivePricingError(null);
                } else {
                    setLivePricingError(`上游 /v1/pricing 未找到模型「${targetModelId}」（可能未上架或当前 Key 无权访问）。`);
                }
            } else {
                const msg = singleRes.reason instanceof Error ? singleRes.reason.message : String(singleRes.reason || '');
                setLivePricingError(`当前线路暂不支持 /v1/pricing 查价：${msg}`);
            }
        } finally {
            if (liveQuerySeqRef.current === seq) {
                setIsCheckingLivePricing(false);
            }
        }
    }, []);

    // Load configs when opening
    useEffect(() => {
        if (isOpen) {
            const newConfigs: Record<string, ModelConfig> = {};
            Object.keys(MODEL_REGISTRY).forEach(key => {
                newConfigs[key] = getModelConfig(key);
            });
            setConfigs(newConfigs);
        }
    }, [isOpen, registryTick]);

    // Reset live error/balance notice when switching edited model
    useEffect(() => {
        setLivePricingError(null);
        setLiveBalance(null);
    }, [editingModelKey, isOpen]);

    // Auto-check routes when opening multi-route model settings with a configured key
    useEffect(() => {
        if (!isOpen || (editingModelKey !== 'SD 2.5' && editingModelKey !== 'SD 2.0' && editingModelKey !== 'HappyWan')) return;
        const current = configsRef.current[editingModelKey] || getModelConfig(editingModelKey);
        if (current?.key?.trim()) {
            handleCheckModelRoutes(editingModelKey, current.baseUrl, current.key);
        } else {
            setSd25RouteStatus({});
        }
    }, [isOpen, editingModelKey, handleCheckModelRoutes]);

    // Group models
    const groupedModels = useMemo(() => {
        // Initialize Other explicitly so it remains even if empty
        const groups: Record<string, string[]> = { 'Other': [] };
        
        Object.keys(MODEL_REGISTRY).forEach(key => {
            const def = MODEL_REGISTRY[key];
            const provider = getProvider(key, def.name);
            if (!groups[provider]) groups[provider] = [];
            groups[provider].push(key);
        });
        return groups;
    }, [registryTick]);

    const providers = Object.keys(groupedModels).sort((a, b) => {
        if (a === 'Custom Models') return -1;
        if (b === 'Custom Models') return 1;
        if (a === 'Other') return 1; // Keep Other at bottom
        if (b === 'Other') return -1;
        return a.localeCompare(b);
    });

    const updateConfig = <K extends keyof ModelConfig>(modelName: string, field: K, value: ModelConfig[K]) => {
        setConfigs(prev => ({
            ...prev,
            [modelName]: { ...prev[modelName], [field]: value }
        }));
    };

    const handleSave = (modelName: string) => {
        if (configs[modelName]) {
            saveModelConfig(modelName, configs[modelName]);
        }
        setEditingModelKey(null);
    };

    const startCreation = (type: 'IMAGE' | 'VIDEO') => {
        setNewModelType(type);
        setNewModelName('');
        setNewModelId('');
        setIsCreating(true);
    };

    const confirmCreation = () => {
        if (!newModelName || !newModelId || !newModelType) return;
        
        const strategyType = newModelType === 'IMAGE' ? 'IMAGE_GEN' : 'VIDEO_GEN_STD'; 
        
        registerCustomModel(newModelName, {
            id: newModelId,
            name: newModelName,
            type: strategyType,
            category: newModelType,
            defaultEndpoint: newModelType === 'IMAGE' ? '/v1/images/generations' : '/v1/videos'
        });

        setConfigs(prev => ({
            ...prev,
            [newModelName]: getModelConfig(newModelName)
        }));

        setRegistryTick(prev => prev + 1);
        setIsCreating(false);
        setNewModelType(null);
        setEditingModelKey(newModelName);
        setSelectedProvider('Custom Models');
    };

    // --- Import / Export Handlers ---
    const handleExportConfig = () => {
        const exportData: any = {
            version: 2,
            timestamp: new Date().toISOString(),
            configs: buildConfigSnapshot(),
            customModels: {}
        };

        // Export Custom Models
        try {
            const customModels = localStorage.getItem('CUSTOM_MODEL_REGISTRY');
            if (customModels) {
                exportData.customModels = JSON.parse(customModels);
            }
        } catch (e) { console.error("Error exporting custom models", e); }

        const blob = new Blob([JSON.stringify(exportData, null, 2)], { type: "application/json" });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = `ai-studio-config-${new Date().toISOString().slice(0, 10)}.json`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);
    };

    const handleImportConfig = (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;

        const reader = new FileReader();
        reader.onload = (event) => {
            try {
                const data = JSON.parse(event.target?.result as string);
                
                let importedCount = 0;

                // Import Custom Models
                if (data.customModels) {
                    Object.entries(data.customModels).forEach(([key, val]: [string, any]) => {
                         registerCustomModel(key, val);
                    });
                }

                // Import Configs
                if (data.configs) {
                    Object.entries(data.configs).forEach(([key, val]: [string, any]) => {
                        saveModelConfig(key, normalizeImportedConfig(key, val));
                        importedCount++;
                    });
                }
                
                // Force refresh
                setRegistryTick(prev => prev + 1);
                
                // Also update local state 'configs' to reflect changes immediately
                const newConfigs: Record<string, ModelConfig> = {};
                // We re-fetch from registry because custom models might have been added
                // Note: MODEL_REGISTRY is updated in memory by registerCustomModel
                Object.keys(MODEL_REGISTRY).forEach(key => {
                    newConfigs[key] = getModelConfig(key);
                });
                setConfigs(newConfigs);

                alert(`Configuration imported successfully! (${importedCount} settings updated)`);
            } catch (err) {
                console.error(err);
                alert('Failed to import configuration: Invalid file format.');
            }
        };
        reader.readAsText(file);
        e.target.value = '';
    };

    // Styling
    const baseBg = isDark ? 'bg-[#18181b]' : 'bg-white';
    const textMain = isDark ? 'text-gray-100' : 'text-gray-900';
    const textSub = isDark ? 'text-gray-400' : 'text-gray-500';
    const borderMain = isDark ? 'border-zinc-800' : 'border-gray-100';
    
    const sidebarBg = isDark ? 'bg-[#18181b] border-zinc-800' : 'bg-white border-gray-100';
    const sidebarItemActive = isDark ? 'bg-zinc-800/80 text-white border-l-2 border-lime-400' : 'bg-lime-50/50 text-lime-700 border-l-2 border-lime-500 font-semibold';
    const sidebarItemInactive = isDark ? 'text-gray-400 hover:bg-zinc-800/50 hover:text-gray-200 border-l-2 border-transparent' : 'text-gray-500 hover:bg-gray-50 hover:text-gray-900 border-l-2 border-transparent';

    const cardBg = isDark ? 'bg-[#1e1e20] border-zinc-700/50' : 'bg-white border-gray-100 shadow-sm';
    const badgeImage = isDark ? 'bg-purple-500/10 text-purple-400 border-purple-500/20' : 'bg-purple-50 text-purple-600 border-purple-100';
    const badgeVideo = isDark ? 'bg-orange-500/10 text-orange-400 border-orange-500/20' : 'bg-orange-50 text-orange-600 border-orange-100';

    const isProviderConnected = (provider: string) => {
        const models = groupedModels[provider] || [];
        return models.some(key => configs[key]?.key && configs[key].key.length > 0);
    };

    const hasKey = (key: string) => {
        return configs[key]?.key && configs[key].key.length > 0;
    };

    const renderConfigForm = () => {
        if (!editingModelKey) return null;
        const config = configs[editingModelKey];
        if (!config) return null;
        const def = MODEL_REGISTRY[editingModelKey];
        const isVideo = def.category === 'VIDEO';

        return (
            <div className="h-full flex flex-col animate-in fade-in slide-in-from-right-4 duration-300">
                 <div className="flex items-center gap-4 mb-6 pb-4 border-b border-dashed border-gray-500/20">
                    <button onClick={() => setEditingModelKey(null)} className={`p-2 rounded-full transition-colors ${isDark ? 'hover:bg-white/5 text-gray-400' : 'hover:bg-gray-100 text-gray-500'}`}>
                        <Icons.ChevronLeft size={20} />
                    </button>
                    <div>
                        <h2 className={`text-lg font-bold ${textMain}`}>{def.name}</h2>
                        <p className={`text-xs font-mono ${textSub}`}>{config.modelId || def.id}</p>
                    </div>
                 </div>

                 <div className="flex-1 overflow-y-auto space-y-5 pr-2 custom-scrollbar">
                     <div className="space-y-1.5">
                        <label className={`text-[10px] font-bold uppercase tracking-wider ${textSub}`}>API Key</label>
                        <div className="relative">
                            <input 
                                type="password" 
                                className={`w-full px-3 py-2.5 rounded-lg text-sm outline-none border transition-all ${isDark ? 'bg-black/30 border-zinc-700 focus:border-lime-500/50 text-white' : 'bg-gray-50 border-gray-200 focus:border-lime-500 text-gray-900'}`}
                                value={config.key || ''} 
                                onChange={(e) => updateConfig(editingModelKey, 'key', e.target.value)}
                                placeholder="sk-..."
                            />
                        </div>
                     </div>

                     <div className="space-y-1.5">
                        <label className={`text-[10px] font-bold uppercase tracking-wider ${textSub}`}>Base URL</label>
                        <input 
                            type="text" 
                            className={`w-full px-3 py-2.5 rounded-lg text-sm outline-none border transition-all ${isDark ? 'bg-black/30 border-zinc-700 focus:border-lime-500/50 text-white' : 'bg-gray-50 border-gray-200 focus:border-lime-500 text-gray-900'}`}
                            value={config.baseUrl || ''} 
                            onChange={(e) => updateConfig(editingModelKey, 'baseUrl', e.target.value)}
                            placeholder="https://api.example.com"
                        />
                     </div>
                     
                     {(editingModelKey === 'SD 2.5' || editingModelKey === 'SD 2.0' || editingModelKey === 'HappyWan') && (() => {
                        const isSD25Editing = editingModelKey === 'SD 2.5';
                        const isSD20Editing = editingModelKey === 'SD 2.0';
                        const routeOptions = isSD20Editing
                            ? SD20_ROUTES
                            : editingModelKey === 'HappyWan'
                                ? HAPPYWAN_ROUTES
                                : SD25_ROUTES;
                        const defaultRouteModelId = isSD20Editing
                            ? SD20_PRIMARY_MODEL_ID
                            : editingModelKey === 'HappyWan'
                                ? HAPPYWAN_PRIMARY_MODEL_ID
                                : SD25_PRIMARY_MODEL_ID;
                        return (
                        <div className={`p-4 rounded-xl border space-y-3 ${isDark ? 'bg-black/25 border-zinc-800' : 'bg-gray-50/90 border-gray-200'}`}>
                            <div className="flex items-center justify-between gap-2">
                                <div>
                                    <div className={`text-xs font-bold ${textMain}`}>线路切换、状态与实时查价</div>
                                    <p className={`text-[11px] mt-0.5 ${textSub}`}>
                                        同一模型内自由切换可用线路，检测仅只读查询 `/v1/models`、`/v1/pricing` 与 `/v1/balance` 不消耗额度
                                    </p>
                                </div>
                                <button
                                    type="button"
                                    onClick={() => handleCheckModelRoutes(editingModelKey, config.baseUrl, config.key)}
                                    disabled={isCheckingSd25Routes}
                                    className={`px-3 py-1.5 rounded-lg text-[11px] font-semibold border flex items-center gap-1.5 shrink-0 transition-colors ${
                                        isCheckingSd25Routes
                                            ? (isDark ? 'bg-zinc-800 border-zinc-700 text-zinc-400 cursor-wait' : 'bg-gray-100 border-gray-200 text-gray-400 cursor-wait')
                                            : (isDark ? 'bg-zinc-800/90 hover:bg-zinc-700 border-zinc-700 text-lime-400' : 'bg-white hover:bg-lime-50 border-gray-200 hover:border-lime-300 text-lime-700 shadow-sm')
                                    }`}
                                >
                                    {isCheckingSd25Routes
                                        ? <Icons.Loader2 size={12} className="animate-spin" />
                                        : <Icons.Zap size={12} />}
                                    <span>{isCheckingSd25Routes ? '检测中...' : '检测线路状态'}</span>
                                </button>
                            </div>

                            <div className={`grid grid-cols-1 gap-2.5 ${routeOptions.length === 3 ? 'md:grid-cols-3' : 'md:grid-cols-2'}`}>
                                {routeOptions.map((route) => {
                                    const activeModelId = String(config.modelId || defaultRouteModelId).trim() || defaultRouteModelId;
                                    const isSelectedRoute = activeModelId === route.modelId;
                                    const probe = sd25RouteStatus[route.modelId];

                                    const statusDotClass = !probe || probe.status === 'idle'
                                        ? (isDark ? 'bg-zinc-600' : 'bg-gray-300')
                                        : probe.status === 'checking'
                                            ? 'bg-sky-400 animate-pulse'
                                            : probe.status === 'available'
                                                ? 'bg-emerald-500 shadow-[0_0_6px_rgba(16,185,129,0.55)]'
                                                : probe.status === 'unauthorized'
                                                    ? 'bg-amber-500'
                                                    : 'bg-rose-500';

                                    const statusTextClass = !probe || probe.status === 'idle'
                                        ? textSub
                                        : probe.status === 'checking'
                                            ? (isDark ? 'text-sky-400' : 'text-sky-600')
                                            : probe.status === 'available'
                                                ? (isDark ? 'text-emerald-400' : 'text-emerald-600')
                                                : probe.status === 'unauthorized'
                                                    ? (isDark ? 'text-amber-400' : 'text-amber-600')
                                                    : (isDark ? 'text-rose-400' : 'text-rose-600');

                                    const statusLabel = !probe || probe.status === 'idle'
                                        ? (config.key?.trim() ? '点击右侧按钮检测状态' : '请先填写 API Key')
                                        : probe.message;

                                    return (
                                        <button
                                            key={route.id}
                                            type="button"
                                            onClick={() => updateConfig(editingModelKey, 'modelId', route.modelId)}
                                            className={`text-left p-3 rounded-xl border transition-all flex flex-col justify-between gap-2 ${
                                                isSelectedRoute
                                                    ? (isDark ? 'bg-lime-500/10 border-lime-500/60 shadow-[0_0_0_1px_rgba(132,204,22,0.25)]' : 'bg-lime-50/80 border-lime-500 shadow-sm')
                                                    : (isDark ? 'bg-[#18181b]/80 border-zinc-800 hover:border-zinc-600' : 'bg-white border-gray-200 hover:border-gray-300')
                                            }`}
                                        >
                                            <div className="space-y-1">
                                                <div className="flex items-center justify-between gap-2">
                                                    <div className="flex items-center gap-1.5 min-w-0">
                                                        <span className={`text-xs font-bold truncate ${textMain}`}>{route.label}</span>
                                                        <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded border shrink-0 ${
                                                            route.id === 'primary'
                                                                ? (isDark ? 'bg-lime-500/15 text-lime-400 border-lime-500/30' : 'bg-lime-100 text-lime-700 border-lime-200')
                                                                : route.id === 'per_second'
                                                                    ? (isDark ? 'bg-amber-500/15 text-amber-400 border-amber-500/30' : 'bg-amber-50 text-amber-700 border-amber-200')
                                                                    : route.id === 'mo'
                                                                        ? (isDark ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30' : 'bg-emerald-50 text-emerald-700 border-emerald-200')
                                                                        : route.id === 'mf'
                                                                            ? (isDark ? 'bg-purple-500/15 text-purple-400 border-purple-500/30' : 'bg-purple-50 text-purple-700 border-purple-200')
                                                                            : route.id === 'tr'
                                                                                ? (isDark ? 'bg-teal-500/15 text-teal-400 border-teal-500/30' : 'bg-teal-50 text-teal-700 border-teal-200')
                                                                                : route.id === 'official' || route.id === 'hy'
                                                                                    ? (isDark ? 'bg-sky-500/15 text-sky-400 border-sky-500/30' : 'bg-sky-50 text-sky-700 border-sky-200')
                                                                                    : (isDark ? 'bg-zinc-800 text-zinc-300 border-zinc-700' : 'bg-gray-100 text-gray-600 border-gray-200')
                                                        }`}>
                                                            {route.badge}
                                                        </span>
                                                    </div>
                                                    {isSelectedRoute && (
                                                        <span className={`inline-flex items-center gap-1 text-[10px] font-bold shrink-0 ${isDark ? 'text-lime-400' : 'text-lime-700'}`}>
                                                            <Icons.Check size={12} />
                                                            当前使用
                                                        </span>
                                                    )}
                                                </div>
                                                <div className={`text-[11px] font-mono ${textSub} truncate`}>{route.modelId}</div>
                                                <p className={`text-[11px] leading-relaxed ${textSub} opacity-90`}>{route.description}</p>
                                                {livePricingMap[route.modelId] && (
                                                    <div className={`mt-1.5 inline-flex flex-wrap items-center gap-1.5 px-2 py-1 rounded-lg border text-[10px] font-semibold ${
                                                        isDark
                                                            ? 'bg-lime-500/10 border-lime-500/30 text-lime-300'
                                                            : 'bg-lime-50 border-lime-200 text-lime-800'
                                                    }`}>
                                                        <span>实时价: {formatLivePricingSummary(livePricingMap[route.modelId])}</span>
                                                        <span className="opacity-75">
                                                            [{livePricingMap[route.modelId].pricing.price_source === 'personal' ? '个人专价' : '分组价'}]
                                                        </span>
                                                    </div>
                                                )}
                                            </div>

                                            <div className={`pt-2 border-t flex items-center gap-1.5 ${isDark ? 'border-zinc-800/80' : 'border-gray-100'}`}>
                                                <span className={`w-2 h-2 rounded-full shrink-0 ${statusDotClass}`} />
                                                <span className={`text-[11px] font-medium truncate ${statusTextClass}`}>{statusLabel}</span>
                                            </div>
                                        </button>
                                    );
                                })}
                            </div>

                            {editingModelKey === 'HappyWan' && (
                                <div className={`pt-2 border-t ${isDark ? 'border-zinc-800' : 'border-gray-200/80'}`}>
                                    <div className={`text-[11px] font-semibold ${textMain}`}>时长自动分流规则</div>
                                    <div className={`text-[10px] mt-0.5 ${textSub}`}>
                                        使用 HappyWan 时，时长 ≤ {HAPPYWAN_PER_SECOND_MAX_DURATION_SEC} 秒强制走按秒线路（{HAPPYWAN_PER_SECOND_MODEL_ID}）；超过 {HAPPYWAN_PER_SECOND_MAX_DURATION_SEC} 秒按当前选中的主线路路由。
                                    </div>
                                </div>
                            )}
                            {isSD25Editing && (
                                <div className={`pt-2 border-t flex items-center justify-between gap-3 ${isDark ? 'border-zinc-800' : 'border-gray-200/80'}`}>
                                    <div className="min-w-0">
                                        <div className={`text-[11px] font-semibold ${textMain}`}>当前线路异常或含参考视频时自动切换兜底线路</div>
                                        <div className={`text-[10px] ${textSub}`}>仅在明确未扣费失败（400/403/429/退款失败）或包含参考视频时自动切至 {SD25_FALLBACK_MODEL_ID}</div>
                                    </div>
                                    <button
                                        type="button"
                                        role="switch"
                                        aria-checked={config.fallbackEnabled !== false}
                                        onClick={() => updateConfig('SD 2.5', 'fallbackEnabled', !(config.fallbackEnabled !== false))}
                                        className={`w-10 h-5 rounded-full p-0.5 transition-colors shrink-0 ${
                                            config.fallbackEnabled !== false
                                                ? 'bg-lime-500'
                                                : (isDark ? 'bg-zinc-700' : 'bg-gray-300')
                                        }`}
                                    >
                                        <span className={`block w-4 h-4 rounded-full bg-white shadow transition-transform ${
                                            config.fallbackEnabled !== false ? 'translate-x-5' : 'translate-x-0'
                                        }`} />
                                    </button>
                                </div>
                            )}
                        </div>
                        );
                     })()}

                     <div className={`p-4 rounded-xl border space-y-2.5 ${isDark ? 'bg-black/25 border-zinc-800' : 'bg-gray-50/90 border-gray-200'}`}>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            <div>
                                <div className={`text-xs font-bold ${textMain}`}>实时价格与账户余额（只读）</div>
                                <p className={`text-[11px] mt-0.5 ${textSub}`}>
                                    实时查询当前模型生效人民币单价（`/v1/pricing`）与钱包余额（`/v1/balance`），不扣费
                                </p>
                            </div>
                            <button
                                type="button"
                                onClick={() => handleQueryLivePricing(editingModelKey, config.baseUrl, config.key, config.modelId || def.id)}
                                disabled={isCheckingLivePricing}
                                className={`px-3 py-1.5 rounded-lg text-[11px] font-semibold border flex items-center gap-1.5 shrink-0 transition-colors ${
                                    isCheckingLivePricing
                                        ? (isDark ? 'bg-zinc-800 border-zinc-700 text-zinc-400 cursor-wait' : 'bg-gray-100 border-gray-200 text-gray-400 cursor-wait')
                                        : (isDark ? 'bg-zinc-800/90 hover:bg-zinc-700 border-zinc-700 text-lime-400' : 'bg-white hover:bg-lime-50 border-gray-200 hover:border-lime-300 text-lime-700 shadow-sm')
                                }`}
                            >
                                {isCheckingLivePricing
                                    ? <Icons.Loader2 size={12} className="animate-spin" />
                                    : <Icons.RefreshCw size={12} />}
                                <span>{isCheckingLivePricing ? '查询中...' : '查询实时价格与余额'}</span>
                            </button>
                        </div>

                        {(() => {
                            const activeId = String(config.modelId || def.id || '').trim();
                            const liveItem = livePricingMap[activeId];
                            return (
                                <div className="space-y-2 text-xs">
                                    {(liveBalance || livePricingGroup) && (
                                        <div className="flex flex-wrap items-center gap-2">
                                            {liveBalance && (
                                                <span className={`px-2.5 py-1 rounded-lg border font-semibold tabular-nums ${
                                                    isDark ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300' : 'bg-emerald-50 border-emerald-200 text-emerald-700'
                                                }`}>
                                                    账户余额：¥{formatYuan(liveBalance.balance)} {liveBalance.currency}
                                                </span>
                                            )}
                                            {livePricingGroup && (
                                                <span className={`px-2.5 py-1 rounded-lg border text-[11px] ${
                                                    isDark ? 'bg-zinc-900 border-zinc-700 text-zinc-300' : 'bg-white border-gray-200 text-gray-700'
                                                }`}>
                                                    计费分组：{livePricingGroup}
                                                </span>
                                            )}
                                        </div>
                                    )}

                                    {liveItem && (
                                        <div className={`p-3 rounded-lg border space-y-1 ${isDark ? 'bg-[#18181b]/80 border-zinc-800' : 'bg-white border-gray-200'}`}>
                                            <div className="flex flex-wrap items-center justify-between gap-2">
                                                <span className={`font-mono font-semibold ${textMain}`}>{liveItem.model}</span>
                                                <div className="flex items-center gap-1.5 text-[10px]">
                                                    <span className={`px-1.5 py-0.5 rounded border font-semibold ${
                                                        liveItem.pricing.price_source === 'personal'
                                                            ? (isDark ? 'bg-amber-500/15 text-amber-300 border-amber-500/30' : 'bg-amber-50 text-amber-700 border-amber-200')
                                                            : (isDark ? 'bg-lime-500/15 text-lime-300 border-lime-500/30' : 'bg-lime-50 text-lime-700 border-lime-200')
                                                    }`}>
                                                        {liveItem.pricing.price_source === 'personal' ? '个人专价' : '分组生效价'}
                                                    </span>
                                                    {liveItem.health?.status && (
                                                        <span className={`px-1.5 py-0.5 rounded border ${isDark ? 'bg-zinc-800 border-zinc-700 text-zinc-300' : 'bg-gray-100 border-gray-200 text-gray-600'}`}>
                                                            健康: {liveItem.health.status}
                                                            {typeof liveItem.health.success_rate === 'number' ? ` (${liveItem.health.success_rate}%)` : ''}
                                                        </span>
                                                    )}
                                                </div>
                                            </div>
                                            <div className={`text-[12px] font-semibold ${isDark ? 'text-lime-400' : 'text-lime-700'}`}>
                                                {formatLivePricingSummary(liveItem)}
                                            </div>
                                            {liveItem.pricing.reference_video_billing && (
                                                <div className={`text-[10px] ${textSub}`}>
                                                    参考视频计费规则：{liveItem.pricing.reference_video_billing}
                                                </div>
                                            )}
                                        </div>
                                    )}

                                    {livePricingError && (
                                        <div className={`text-[11px] px-3 py-2 rounded-lg border ${
                                            isDark ? 'bg-amber-500/10 border-amber-500/30 text-amber-300' : 'bg-amber-50 border-amber-200 text-amber-700'
                                        }`}>
                                            {livePricingError}
                                        </div>
                                    )}
                                </div>
                            );
                        })()}
                     </div>

                     <div className="space-y-1.5">
                        <label className={`text-[10px] font-bold uppercase tracking-wider ${textSub}`}>Model ID</label>
                        <input 
                            type="text" 
                            className={`w-full px-3 py-2.5 rounded-lg text-sm outline-none border transition-all ${isDark ? 'bg-black/30 border-zinc-700 focus:border-lime-500/50 text-white' : 'bg-gray-50 border-gray-200 focus:border-lime-500 text-gray-900'}`}
                            value={config.modelId || ''} 
                            onChange={(e) => updateConfig(editingModelKey, 'modelId', e.target.value)}
                            placeholder={def.id}
                        />
                     </div>

                     <div className="space-y-1.5">
                        <label className={`text-[10px] font-bold uppercase tracking-wider ${textSub}`}>Endpoint</label>
                        <input 
                            type="text" 
                            className={`w-full px-3 py-2.5 rounded-lg text-sm outline-none border transition-all ${isDark ? 'bg-black/30 border-zinc-700 focus:border-lime-500/50 text-white' : 'bg-gray-50 border-gray-200 focus:border-lime-500 text-gray-900'}`}
                            value={config.endpoint || ''} 
                            onChange={(e) => updateConfig(editingModelKey, 'endpoint', e.target.value)}
                        />
                     </div>

                     {isVideo && (
                        <>
                            <div className="space-y-1.5">
                                <label className={`text-[10px] font-bold uppercase tracking-wider ${textSub}`}>Query Endpoint</label>
                                <input 
                                    type="text" 
                                    className={`w-full px-3 py-2.5 rounded-lg text-sm outline-none border transition-all ${isDark ? 'bg-black/30 border-zinc-700 focus:border-lime-500/50 text-white' : 'bg-gray-50 border-gray-200 focus:border-lime-500 text-gray-900'}`}
                                    value={config.queryEndpoint || ''} 
                                    onChange={(e) => updateConfig(editingModelKey, 'queryEndpoint', e.target.value)}
                                    placeholder="/v1/video/query"
                                />
                            </div>
                            <div className="space-y-1.5">
                                <label className={`text-[10px] font-bold uppercase tracking-wider ${textSub}`}>Download Endpoint</label>
                                <input 
                                    type="text" 
                                    className={`w-full px-3 py-2.5 rounded-lg text-sm outline-none border transition-all ${isDark ? 'bg-black/30 border-zinc-700 focus:border-lime-500/50 text-white' : 'bg-gray-50 border-gray-200 focus:border-lime-500 text-gray-900'}`}
                                    value={config.downloadEndpoint || ''} 
                                    onChange={(e) => updateConfig(editingModelKey, 'downloadEndpoint', e.target.value)}
                                    placeholder="/v1/files/retrieve"
                                />
                            </div>
                        </>
                     )}
                 </div>

                 <div className="pt-4 flex justify-end gap-2">
                     <button onClick={() => setEditingModelKey(null)} className={`px-4 py-2 rounded-lg text-xs font-semibold transition-colors ${isDark ? 'hover:bg-white/5 text-gray-400' : 'hover:bg-gray-100 text-gray-600'}`}>Cancel</button>
                     <button onClick={() => handleSave(editingModelKey)} className="px-6 py-2 rounded-lg text-xs font-bold bg-lime-500 hover:bg-lime-400 text-zinc-950 shadow-lg shadow-lime-500/20">Save Configuration</button>
                 </div>
            </div>
        );
    };

    const renderCreationDialog = () => (
        <div className="flex-1 p-4 md:p-10 flex items-center justify-center animate-in fade-in zoom-in-95 duration-200 overflow-y-auto">
            <div className={`w-full max-w-md p-6 md:p-8 rounded-2xl border ${isDark ? 'bg-[#1e1e20] border-zinc-700' : 'bg-white border-gray-200'} shadow-2xl`}>
                <h3 className={`text-lg font-bold mb-6 ${textMain}`}>Add Custom Model</h3>
                <div className="space-y-4">
                    <div>
                        <label className={`block text-xs font-bold uppercase tracking-wider mb-2 ${textSub}`}>Name</label>
                        <input type="text" className={`w-full px-3 py-2.5 rounded-lg text-sm outline-none border ${isDark ? 'bg-black/30 border-zinc-700 text-white' : 'bg-gray-50 border-gray-200 text-gray-900'}`} placeholder="My Model" value={newModelName} onChange={(e) => setNewModelName(e.target.value)} autoFocus />
                    </div>
                    <div>
                        <label className={`block text-xs font-bold uppercase tracking-wider mb-2 ${textSub}`}>Model ID</label>
                        <input type="text" className={`w-full px-3 py-2.5 rounded-lg text-sm outline-none border ${isDark ? 'bg-black/30 border-zinc-700 text-white' : 'bg-gray-50 border-gray-200 text-gray-900'}`} placeholder="model-v1" value={newModelId} onChange={(e) => setNewModelId(e.target.value)} />
                    </div>
                </div>
                <div className="flex gap-3 mt-8">
                    <button onClick={() => { setIsCreating(false); setNewModelType(null); }} className={`flex-1 py-2.5 rounded-lg text-xs font-bold ${isDark ? 'bg-white/5 text-gray-400' : 'bg-gray-100 text-gray-600'}`}>Cancel</button>
                    <button onClick={confirmCreation} disabled={!newModelName || !newModelId} className="flex-1 py-2.5 rounded-lg text-xs font-bold bg-lime-500 text-zinc-950">Create</button>
                </div>
            </div>
        </div>
    );

    if (!isOpen) return null;

    return (
        <div className="fixed inset-0 z-[250] flex items-center justify-center md:p-6 bg-black/60 backdrop-blur-sm animate-in fade-in duration-200" onClick={onClose} onTouchEnd={(e) => { e.preventDefault(); onClose(); }}>
            <div className={`w-full h-full md:max-w-6xl md:h-[85vh] md:rounded-2xl overflow-hidden flex flex-col md:flex-row shadow-2xl border-0 md:border ${isDark ? 'bg-[#0B0C0E] border-zinc-800' : 'bg-white border-gray-200'}`} onClick={(e) => e.stopPropagation()} onTouchEnd={(e) => e.stopPropagation()}>
                
                {/* Sidebar - Collapsible or top/bottom on mobile? Let's stack vertical on mobile */}
                <div className={`w-full md:w-64 flex flex-col border-b md:border-b-0 md:border-r ${sidebarBg} max-h-[35vh] md:max-h-full`}>
                    <div className="p-4 md:p-6 pb-2 md:pb-4 border-b border-dashed border-gray-500/10 flex justify-between items-center md:block">
                        <div className={`flex items-center gap-3`}>
                            <div className="p-2 bg-lime-500 rounded-lg shadow-lg shadow-lime-500/20"><Icons.Settings size={18} className="text-zinc-950"/></div>
                            <h2 className={`font-bold text-base ${textMain}`}>API Manager</h2>
                        </div>
                        {/* Mobile close button for convenience */}
                        <button onClick={onClose} className="md:hidden p-2 text-gray-500"><Icons.X size={20}/></button>
                    </div>

                    <div className="flex-1 overflow-y-auto py-2 md:py-6 px-4 space-y-1 md:space-y-2 custom-scrollbar">
                        <div className={`px-2 py-2 text-[10px] font-bold text-gray-400 uppercase tracking-wider mb-1 md:mb-2`}>Service Providers <span className="ml-1 opacity-50">{providers.length}</span></div>
                        {providers.map(provider => {
                            const isActive = selectedProvider === provider;
                            const isConnected = isProviderConnected(provider);
                            const providerFallbackIcon =
                                provider === 'Custom Models' ? Icons.User : provider === 'Other' ? Icons.Database : Icons.Cpu;
                            
                            return (
                                <button
                                    key={provider}
                                    onClick={() => { setSelectedProvider(provider); setEditingModelKey(null); setIsCreating(false); }}
                                    className={`w-full flex items-center justify-between px-3 py-2 md:py-3 rounded-lg text-xs transition-colors duration-200 group ${isActive ? sidebarItemActive : sidebarItemInactive}`}
                                >
                                    <div className="flex items-center gap-3">
                                        <BrandIcon
                                            label={provider}
                                            mode="provider"
                                            size={14}
                                            fallbackIcon={providerFallbackIcon}
                                            whiteOnDark={isDark}
                                            className={isActive ? 'text-lime-600 dark:text-lime-400' : isDark ? 'text-zinc-500' : 'text-gray-400'}
                                        />
                                        <span className="font-medium">{provider}</span>
                                    </div>
                                    {isConnected && (
                                        <div className="w-1.5 h-1.5 rounded-full bg-emerald-500 shadow-[0_0_8px_rgba(16,185,129,0.4)]"></div>
                                    )}
                                </button>
                            );
                        })}
                    </div>

                    {/* Footer Actions */}
                    <div className={`p-4 border-t mt-auto ${isDark ? 'border-zinc-800' : 'border-gray-200'} hidden md:block`}>
                        <div className="grid grid-cols-2 gap-2">
                            <button 
                                onClick={() => configInputRef.current?.click()} 
                                className={`flex items-center justify-center gap-2 px-3 py-2 rounded-lg text-xs font-bold transition-colors ${isDark ? 'bg-zinc-800 text-gray-300 hover:bg-zinc-700 hover:text-white' : 'bg-gray-100 text-gray-600 hover:bg-gray-200 hover:text-gray-900'}`}
                            >
                                <Icons.Upload size={14} /> Import
                            </button>
                            <button 
                                onClick={handleExportConfig} 
                                className={`flex items-center justify-center gap-2 px-3 py-2 rounded-lg text-xs font-bold transition-colors ${isDark ? 'bg-zinc-800 text-gray-300 hover:bg-zinc-700 hover:text-white' : 'bg-gray-100 text-gray-600 hover:bg-gray-200 hover:text-gray-900'}`}
                            >
                                <Icons.Download size={14} /> Export
                            </button>
                        </div>
                        <input type="file" ref={configInputRef} hidden accept=".json" onChange={handleImportConfig} />
                    </div>
                </div>

                {/* Main Content */}
                <div className={`flex-1 flex flex-col min-w-0 ${baseBg} overflow-hidden`}>
                    {isCreating ? renderCreationDialog() : editingModelKey ? (
                        <div className="flex-1 p-4 md:p-8 overflow-hidden h-full">{renderConfigForm()}</div>
                    ) : (
                        <>
                            {/* Header */}
                            <div className={`px-4 md:px-8 py-4 md:py-6 border-b flex items-center justify-between ${borderMain}`}>
                                <div className="flex items-center gap-3">
                                    <h1 className={`text-lg md:text-xl font-bold ${textMain}`}>{selectedProvider}</h1>
                                    {isProviderConnected(selectedProvider) && (
                                        <span className="px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-500 text-[10px] font-bold border border-emerald-500/20">Connected</span>
                                    )}
                                </div>
                                <div className="flex gap-2">
                                     <button onClick={() => startCreation('IMAGE')} className={`px-3 py-1.5 rounded-md text-[10px] font-bold border transition-colors flex items-center gap-1.5 ${isDark ? 'border-zinc-700 hover:border-zinc-500 text-gray-300' : 'border-gray-200 hover:border-gray-300 text-gray-600'}`}>
                                        <Icons.Plus size={12}/> <span className="hidden sm:inline">Custom Model</span><span className="sm:hidden">Add</span>
                                     </button>
                                </div>
                            </div>

                            {/* Grid - Key added for animation reset on provider change */}
                            <div key={selectedProvider} className="flex-1 overflow-y-auto p-4 md:p-8 custom-scrollbar animate-in fade-in slide-in-from-bottom-4 duration-300">
                                {groupedModels[selectedProvider]?.length > 0 ? (
                                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                                        {groupedModels[selectedProvider]?.map(key => {
                                            const def = MODEL_REGISTRY[key];
                                            const isVideo = def.category === 'VIDEO';
                                            const active = hasKey(key);
                                            const displayedModelId = configs[key]?.modelId || def.id;
                                            const routeBadge = key === 'SD 2.5'
                                                ? (displayedModelId.trim() === SD25_FALLBACK_MODEL_ID
                                                    ? { label: '兜底线路', tone: 'amber' }
                                                    : displayedModelId.trim() === SD25_AZ_MODEL_ID
                                                        ? { label: '官转线路', tone: 'sky' }
                                                        : displayedModelId.trim() === SD25_MF_MODEL_ID
                                                            ? { label: 'MF线路', tone: 'purple' }
                                                            : displayedModelId.trim() === SD25_TR_MODEL_ID
                                                                ? { label: 'TR线路', tone: 'emerald' }
                                                                : { label: '主线路', tone: 'lime' })
                                                : key === 'SD 2.0'
                                                    ? (displayedModelId.trim() === SD20_HY_MODEL_ID
                                                        ? { label: '不卡脸线路', tone: 'sky' }
                                                        : { label: '主线路', tone: 'lime' })
                                                    : key === 'HappyWan'
                                                        ? (displayedModelId.trim() === HAPPYWAN_MO_MODEL_ID
                                                            ? { label: 'MO特惠线路', tone: 'emerald' }
                                                            : displayedModelId.trim() === HAPPYWAN_PER_SECOND_MODEL_ID
                                                                ? { label: '按秒线路', tone: 'amber' }
                                                                : { label: '主线路', tone: 'lime' })
                                                        : null;

                                            return (
                                                <div 
                                                    key={key} 
                                                    onClick={() => setEditingModelKey(key)}
                                                    className={`relative p-5 rounded-xl border cursor-pointer transition-all duration-200 hover:translate-y-[-2px] hover:shadow-md group flex flex-col justify-between min-h-[120px] md:min-h-[140px] ${cardBg} ${isDark ? 'hover:border-zinc-600' : 'hover:border-lime-200'}`}
                                                >
                                                    <div className="flex justify-between items-start mb-3">
                                                        <span className={`text-[9px] font-extrabold px-1.5 py-0.5 rounded border uppercase tracking-wider ${isVideo ? badgeVideo : badgeImage}`}>
                                                            {def.category}
                                                        </span>
                                                        {routeBadge && (
                                                            <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded border ${
                                                                routeBadge.tone === 'amber'
                                                                    ? (isDark ? 'bg-amber-500/10 text-amber-400 border-amber-500/20' : 'bg-amber-50 text-amber-700 border-amber-200')
                                                                    : routeBadge.tone === 'emerald'
                                                                        ? (isDark ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20' : 'bg-emerald-50 text-emerald-700 border-emerald-200')
                                                                        : routeBadge.tone === 'purple'
                                                                            ? (isDark ? 'bg-purple-500/10 text-purple-400 border-purple-500/20' : 'bg-purple-50 text-purple-700 border-purple-200')
                                                                            : routeBadge.tone === 'sky'
                                                                                ? (isDark ? 'bg-sky-500/10 text-sky-400 border-sky-500/20' : 'bg-sky-50 text-sky-700 border-sky-200')
                                                                                : (isDark ? 'bg-lime-500/10 text-lime-400 border-lime-500/20' : 'bg-lime-50 text-lime-700 border-lime-200')
                                                            }`}>
                                                                {routeBadge.label}
                                                            </span>
                                                        )}
                                                    </div>
                                                    
                                                    <div>
                                                        <h3 className={`font-bold text-sm mb-1 ${textMain}`}>{def.name}</h3>
                                                        <p className={`text-[10px] font-mono ${textSub} opacity-70 truncate`}>{displayedModelId}</p>
                                                    </div>

                                                    <div className="flex items-center gap-2 mt-4">
                                                        <div className={`w-2 h-2 rounded-full ${active ? 'bg-emerald-500 shadow-[0_0_5px_rgba(16,185,129,0.5)]' : (isDark ? 'bg-zinc-700' : 'bg-gray-300')}`}></div>
                                                        <span className={`text-[10px] font-medium ${active ? (isDark ? 'text-gray-300' : 'text-gray-600') : (isDark ? 'text-zinc-600' : 'text-gray-400')}`}>
                                                            {active ? 'Active' : 'Missing Key'}
                                                        </span>
                                                    </div>
                                                </div>
                                            );
                                        })}
                                    </div>
                                ) : (
                                    <div className={`w-full h-full flex items-center justify-center ${textSub} text-xs italic`}>
                                        No models in this group
                                    </div>
                                )}
                            </div>
                        </>
                    )}
                </div>
            </div>
        </div>
    );
};
