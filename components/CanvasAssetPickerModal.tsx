import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Connection, NodeData, NodeType } from '../types';
import { Icons } from './Icons';

interface CanvasAssetPickerModalProps {
    isOpen: boolean;
    targetNode: NodeData | null;
    nodes: NodeData[];
    connections: Connection[];
    isDark: boolean;
    onClose: () => void;
    onConnect: (sourceId: string, targetId: string) => void;
    onDisconnect: (connectionId: string) => void;
    onPreview: (media: { url: string; type: 'image' | 'video' }) => void;
}

type AssetFilterKind = 'all' | 'image' | 'video' | 'audio';

interface CandidateAsset {
    node: NodeData;
    kind: 'image' | 'video' | 'audio';
    previewSrc: string;
    fullSrc: string;
    title: string;
    connectionId: string | null;
}

export const CanvasAssetPickerModal: React.FC<CanvasAssetPickerModalProps> = ({
    isOpen,
    targetNode,
    nodes,
    connections,
    isDark,
    onClose,
    onConnect,
    onDisconnect,
    onPreview,
}) => {
    const [activeFilter, setActiveFilter] = useState<AssetFilterKind>('all');

    useEffect(() => {
        if (!isOpen) return;
        setActiveFilter('all');
        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') {
                onClose();
            }
        };
        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [isOpen, onClose]);

    const allowAudio = targetNode?.type === NodeType.TEXT_TO_VIDEO;

    const candidates = useMemo<CandidateAsset[]>(() => {
        if (!isOpen || !targetNode) return [];

        const list: CandidateAsset[] = [];
        for (const n of nodes) {
            if (n.id === targetNode.id) continue;
            if (n.type === NodeType.GROUP || n.type === NodeType.CREATIVE_DESC) continue;

            const isAudioNode = n.type === NodeType.AUDIO || (!!n.audioSrc && !n.videoSrc && !n.imageSrc && !n.originalImageSrc);
            if (isAudioNode && !allowAudio) continue;

            const previewSrc = n.videoSrc || n.imageSrc || n.originalImageSrc || n.audioSrc || '';
            const fullSrc = n.videoSrc || n.originalImageSrc || n.imageSrc || n.audioSrc || '';
            const hasLocalAudio = n.type === NodeType.AUDIO && !!n.audioFile;
            if (!previewSrc && !hasLocalAudio) continue;

            const kind: 'image' | 'video' | 'audio' = isAudioNode
                ? 'audio'
                : n.videoSrc
                    ? 'video'
                    : 'image';

            const existingConn = connections.find(
                (c) => c.sourceId === n.id && c.targetId === targetNode.id
            );

            list.push({
                node: n,
                kind,
                previewSrc,
                fullSrc,
                title: n.title || n.audioFileName || '未命名素材',
                connectionId: existingConn ? existingConn.id : null,
            });
        }
        return list;
    }, [allowAudio, connections, isOpen, nodes, targetNode]);

    const counts = useMemo(() => {
        let image = 0;
        let video = 0;
        let audio = 0;
        for (const item of candidates) {
            if (item.kind === 'image') image++;
            else if (item.kind === 'video') video++;
            else audio++;
        }
        return { all: candidates.length, image, video, audio };
    }, [candidates]);

    const filtered = useMemo(() => {
        if (activeFilter === 'all') return candidates;
        return candidates.filter((item) => item.kind === activeFilter);
    }, [activeFilter, candidates]);

    const connectedCount = useMemo(
        () => candidates.filter((item) => !!item.connectionId).length,
        [candidates]
    );

    if (!isOpen || !targetNode || typeof document === 'undefined') return null;

    const modalSurface = isDark
        ? 'bg-[#141417] border-white/[0.10] text-zinc-100 shadow-[0_32px_90px_rgba(0,0,0,0.85)]'
        : 'bg-white border-gray-200 text-gray-900 shadow-[0_28px_80px_rgba(15,23,42,0.18)]';
    const subSurface = isDark
        ? 'border-white/[0.08] bg-[#19191D]'
        : 'border-gray-200/80 bg-gray-50/90';
    const cardBase = isDark
        ? 'bg-[#1D1D22] border-white/[0.08] hover:border-lime-400/60'
        : 'bg-gray-50 border-gray-200 hover:border-lime-500/70';

    const tabs: { id: AssetFilterKind; label: string; count: number }[] = [
        { id: 'all', label: '当前画布', count: counts.all },
        { id: 'image', label: '图片', count: counts.image },
        { id: 'video', label: '视频', count: counts.video },
        ...(allowAudio ? [{ id: 'audio' as const, label: '音频', count: counts.audio }] : []),
    ];

    return createPortal(
        <div
            className="fixed inset-0 z-[250] flex items-center justify-center p-4 sm:p-6 bg-black/65 backdrop-blur-sm animate-in fade-in duration-150"
            onMouseDown={(e) => {
                e.stopPropagation();
                if (e.target === e.currentTarget) onClose();
            }}
            onTouchStart={(e) => e.stopPropagation()}
            onWheel={(e) => e.stopPropagation()}
            data-interactive="true"
        >
            <div
                className={`w-full max-w-[960px] max-h-[82vh] rounded-[22px] border flex flex-col overflow-hidden ${modalSurface}`}
                onMouseDown={(e) => e.stopPropagation()}
                onTouchStart={(e) => e.stopPropagation()}
                onWheel={(e) => e.stopPropagation()}
                data-interactive="true"
            >
                {/* Header */}
                <div className={`px-5 py-3.5 border-b flex items-center justify-between gap-4 ${subSurface}`}>
                    <div className="flex items-center gap-4 min-w-0 flex-wrap">
                        <h3 className="text-[15px] font-semibold tracking-tight shrink-0">
                            选择参考素材
                        </h3>
                        <div className="flex items-center gap-1.5">
                            {tabs.map((tab) => {
                                const isActive = activeFilter === tab.id;
                                return (
                                    <button
                                        key={tab.id}
                                        type="button"
                                        onClick={() => setActiveFilter(tab.id)}
                                        className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors flex items-center gap-1.5 cursor-pointer ${
                                            isActive
                                                ? (isDark
                                                    ? 'bg-lime-500/15 text-lime-300 border border-lime-500/35'
                                                    : 'bg-lime-100 text-lime-800 border border-lime-300')
                                                : (isDark
                                                    ? 'text-zinc-400 hover:text-zinc-200 hover:bg-white/[0.06] border border-transparent'
                                                    : 'text-gray-500 hover:text-gray-800 hover:bg-gray-200/70 border border-transparent')
                                        }`}
                                    >
                                        <span>{tab.label}</span>
                                        <span className="text-[11px] opacity-70 tabular-nums">{tab.count}</span>
                                    </button>
                                );
                            })}
                        </div>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                        <span className={`text-xs font-medium tabular-nums ${isDark ? 'text-zinc-400' : 'text-gray-500'}`}>
                            已接入 {connectedCount} 项
                        </span>
                        <button
                            type="button"
                            onClick={onClose}
                            aria-label="关闭"
                            className={`w-8 h-8 rounded-lg flex items-center justify-center transition-colors cursor-pointer ${
                                isDark
                                    ? 'text-zinc-400 hover:text-white hover:bg-white/[0.08]'
                                    : 'text-gray-500 hover:text-gray-900 hover:bg-gray-200/70'
                            }`}
                        >
                            <Icons.X size={16} />
                        </button>
                    </div>
                </div>

                {/* Body Grid */}
                <div className="flex-1 overflow-y-auto p-4 sm:p-5 custom-scrollbar">
                    {filtered.length === 0 ? (
                        <div className={`h-[300px] flex flex-col items-center justify-center gap-3 rounded-2xl border border-dashed ${
                            isDark ? 'border-white/[0.08] text-zinc-500' : 'border-gray-200 text-gray-400'
                        }`}>
                            <div className={`w-12 h-12 rounded-full flex items-center justify-center ${
                                isDark ? 'bg-white/[0.04] text-zinc-400' : 'bg-gray-100 text-gray-500'
                            }`}>
                                <Icons.Layers size={22} />
                            </div>
                            <p className="text-sm font-medium">当前画布暂无可添加的参考素材，请先生成或上传素材节点</p>
                        </div>
                    ) : (
                        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3">
                            {filtered.map((item) => {
                                const isConnected = !!item.connectionId;
                                const kindLabel = item.kind === 'video' ? '视频' : item.kind === 'audio' ? '音频' : '图片';

                                return (
                                    <div
                                        key={item.node.id}
                                        onClick={() => {
                                            if (item.connectionId) {
                                                onDisconnect(item.connectionId);
                                            } else {
                                                onConnect(item.node.id, targetNode.id);
                                            }
                                        }}
                                        className={`group relative rounded-xl border overflow-hidden cursor-pointer transition-all flex flex-col ${
                                            isConnected
                                                ? (isDark
                                                    ? 'border-lime-400/90 bg-[#1E2318] shadow-[0_0_0_1px_rgba(163,230,53,0.45)]'
                                                    : 'border-lime-500 bg-lime-50/40 shadow-[0_0_0_1px_rgba(132,204,22,0.35)]')
                                                : cardBase
                                        }`}
                                    >
                                        <div className={`relative aspect-square w-full overflow-hidden ${isDark ? 'bg-black/40' : 'bg-gray-100'}`}>
                                            {item.kind === 'audio' ? (
                                                <div className={`w-full h-full flex flex-col items-center justify-center gap-2 ${
                                                    isDark ? 'bg-amber-500/10 text-amber-300' : 'bg-amber-50 text-amber-600'
                                                }`}>
                                                    <Icons.AudioLines size={32} />
                                                    <span className="text-[11px] font-medium opacity-80 px-2 truncate max-w-full">
                                                        {item.node.audioFileName || '音频素材'}
                                                    </span>
                                                </div>
                                            ) : item.kind === 'video' ? (
                                                <video
                                                    src={item.previewSrc}
                                                    className="w-full h-full object-cover pointer-events-none"
                                                    muted
                                                    playsInline
                                                    preload="metadata"
                                                />
                                            ) : (
                                                <img
                                                    src={item.previewSrc}
                                                    alt={item.title}
                                                    className="w-full h-full object-cover pointer-events-none transition-transform duration-200 group-hover:scale-[1.03]"
                                                    loading="lazy"
                                                    decoding="async"
                                                />
                                            )}

                                            {/* Top-left connected status */}
                                            {isConnected && (
                                                <span className="absolute top-2 left-2 px-2 py-0.5 rounded-full bg-lime-500 text-zinc-950 text-[10px] font-bold shadow">
                                                    已接入
                                                </span>
                                            )}

                                            {/* Top hover actions */}
                                            <div className="absolute top-2 right-2 flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                                                {item.kind !== 'audio' && item.fullSrc && (
                                                    <button
                                                        type="button"
                                                        onClick={(e) => {
                                                            e.stopPropagation();
                                                            onPreview({ url: item.fullSrc, type: item.kind });
                                                        }}
                                                        className="px-2 py-1 rounded-full bg-black/75 hover:bg-black text-white text-[11px] font-medium flex items-center gap-1 backdrop-blur-sm cursor-pointer"
                                                        title="查看大图/视频"
                                                    >
                                                        <Icons.Eye size={11} />
                                                        <span>查看</span>
                                                    </button>
                                                )}
                                                <button
                                                    type="button"
                                                    onClick={(e) => {
                                                        e.stopPropagation();
                                                        if (item.connectionId) {
                                                            onDisconnect(item.connectionId);
                                                        } else {
                                                            onConnect(item.node.id, targetNode.id);
                                                        }
                                                    }}
                                                    className={`px-2 py-1 rounded-full text-[11px] font-semibold flex items-center gap-1 backdrop-blur-sm cursor-pointer transition-colors ${
                                                        isConnected
                                                            ? 'bg-red-500/90 hover:bg-red-500 text-white'
                                                            : 'bg-lime-500 hover:bg-lime-400 text-zinc-950'
                                                    }`}
                                                >
                                                    {isConnected ? <Icons.X size={11} strokeWidth={2.5} /> : <Icons.Check size={11} strokeWidth={2.5} />}
                                                    <span>{isConnected ? '移除' : '应用'}</span>
                                                </button>
                                            </div>
                                        </div>

                                        <div className={`px-2.5 py-2 flex items-center justify-between gap-2 border-t ${
                                            isDark ? 'border-white/[0.06] bg-[#16161A]' : 'border-gray-200/70 bg-white'
                                        }`}>
                                            <span className="text-xs font-medium truncate">{item.title}</span>
                                            <span className={`text-[10px] px-1.5 py-0.5 rounded shrink-0 font-medium ${
                                                isDark ? 'bg-white/[0.06] text-zinc-400' : 'bg-gray-100 text-gray-500'
                                            }`}>
                                                {kindLabel}
                                            </span>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </div>

                {/* Footer */}
                <div className={`px-5 py-3 border-t flex items-center justify-between gap-4 ${subSurface}`}>
                    <span className={`text-xs ${isDark ? 'text-zinc-400' : 'text-gray-500'}`}>
                        点击卡片直接添加或移除画布内参考素材
                    </span>
                    <button
                        type="button"
                        onClick={onClose}
                        className="px-5 py-2 rounded-xl text-xs font-bold bg-lime-500 hover:bg-lime-400 text-zinc-950 transition-colors shadow-sm cursor-pointer"
                    >
                        完成
                    </button>
                </div>
            </div>
        </div>,
        document.body
    );
};
