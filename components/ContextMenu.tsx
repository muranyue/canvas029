import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Icons } from './Icons';
import { NodeType } from '../types';

interface ContextMenuData {
    type: 'CANVAS' | 'NODE';
    nodeId?: string;
    nodeType?: any;
    x: number;
    y: number;
    worldX: number;
    worldY: number;
}

interface ContextMenuProps {
    contextMenu: ContextMenuData;
    isDark: boolean;
    onClose: () => void;
    onCopy: () => void;
    onPaste: (pos: { x: number; y: number }) => void;
    onDelete: (id: string) => void;
    onUngroup: () => void;
    onReplaceImage: (nodeId: string) => void;
    onCopyImageData: (nodeId: string) => void;
    onAddNode: (type: NodeType, x: number, y: number) => void;
    onUploadMedia?: (pos: { x: number; y: number }) => void;
    onAutoLayout?: () => void;
    hasCopiedData: boolean;
}

const TextGlyphIcon = () => (
    <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <path d="M2.75 4.25H13.25" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
        <path d="M2.75 8H11" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
        <path d="M2.75 11.75H7.75" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
    </svg>
);

const ImageCardGlyphIcon = () => (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <rect x="2" y="2.5" width="12" height="11" rx="3" fill="currentColor" />
        <circle cx="10.5" cy="5.75" r="1.15" fill="var(--ctx-glyph-cutout, #1E1F1D)" />
    </svg>
);

const VideoPlayGlyphIcon = () => (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <rect x="2" y="2.5" width="12" height="11" rx="3" fill="currentColor" />
        <path d="M6.8 5.8L10.4 8L6.8 10.2V5.8Z" fill="var(--ctx-glyph-cutout, #1E1F1D)" />
    </svg>
);

interface MenuRowProps {
    id: string;
    icon: React.ReactNode;
    label: string;
    description?: string;
    disabled?: boolean;
    danger?: boolean;
    isDark: boolean;
    isHovered: boolean;
    onHover: (id: string) => void;
    onClick: () => void;
}

const MenuRow: React.FC<MenuRowProps> = ({
    id,
    icon,
    label,
    description,
    disabled = false,
    danger = false,
    isDark,
    isHovered,
    onHover,
    onClick,
}) => {

    const activeRowClass = danger
        ? isDark
            ? 'bg-red-500/[0.14] text-red-300'
            : 'bg-red-50 text-red-600'
        : isDark
            ? 'bg-white/[0.085] text-white'
            : 'bg-black/[0.055] text-zinc-900';

    const idleRowClass = danger
        ? isDark
            ? 'text-red-400/90'
            : 'text-red-500'
        : isDark
            ? 'text-zinc-200'
            : 'text-zinc-800';

    const iconBoxClass = danger
        ? isDark
            ? isHovered
                ? 'bg-red-500/20 text-red-300'
                : 'bg-red-500/[0.1] text-red-400'
            : isHovered
                ? 'bg-red-100 text-red-600'
                : 'bg-red-50 text-red-500'
        : isDark
            ? isHovered
                ? 'bg-white/[0.11] text-white'
                : 'bg-white/[0.06] text-zinc-200'
            : isHovered
                ? 'bg-black/[0.08] text-zinc-900'
                : 'bg-black/[0.045] text-zinc-700';

    return (
        <button
            type="button"
            disabled={disabled}
            onMouseEnter={() => {
                if (!disabled) onHover(id);
            }}
            onFocus={() => {
                if (!disabled) onHover(id);
            }}
            onClick={onClick}
            className={`relative z-10 w-full flex items-center gap-3 px-2 py-2 rounded-[14px] text-left transition-all duration-150 focus:outline-none ${
                disabled
                    ? 'opacity-40 cursor-not-allowed'
                    : isHovered
                        ? activeRowClass
                        : idleRowClass
            }`}
        >
            <span
                className={`w-8 h-8 rounded-[10px] flex items-center justify-center shrink-0 transition-colors duration-150 ${iconBoxClass}`}
            >
                {icon}
            </span>
            <span className="flex flex-col min-w-0 flex-1">
                <span className="text-[13.5px] font-medium leading-tight tracking-[0.01em] truncate">
                    {label}
                </span>
                {description && isHovered && !disabled && (
                    <span
                        className={`text-[11px] leading-tight mt-0.5 truncate ${
                            danger
                                ? isDark
                                    ? 'text-red-300/75'
                                    : 'text-red-500/80'
                                : isDark
                                    ? 'text-zinc-400'
                                    : 'text-zinc-500'
                        }`}
                    >
                        {description}
                    </span>
                )}
            </span>
        </button>
    );
};

export const ContextMenu: React.FC<ContextMenuProps> = ({
    contextMenu,
    isDark,
    onClose,
    onCopy,
    onPaste,
    onDelete,
    onUngroup,
    onReplaceImage,
    onCopyImageData,
    onAddNode,
    onUploadMedia,
    onAutoLayout,
    hasCopiedData,
}) => {
    const menuRef = useRef<HTMLDivElement | null>(null);
    const [pos, setPos] = useState<{ left: number; top: number }>({
        left: contextMenu.x,
        top: contextMenu.y,
    });
    const [hoveredId, setHoveredId] = useState<string | null>(null);

    useLayoutEffect(() => {
        setHoveredId(null);
        const menuEl = menuRef.current;
        if (menuEl) {
            menuEl.style.setProperty('--glow-opacity', '0');
        }
        const margin = 12;
        const vw = window.innerWidth;
        const vh = window.innerHeight;
        const width = menuEl?.offsetWidth || (contextMenu.type === 'CANVAS' ? 248 : 204);
        const height = menuEl?.offsetHeight || (contextMenu.type === 'CANVAS' ? 420 : 210);

        const clampedLeft = Math.max(margin, Math.min(contextMenu.x, vw - width - margin));
        const clampedTop = Math.max(margin, Math.min(contextMenu.y, vh - height - margin));
        setPos({ left: clampedLeft, top: clampedTop });
    }, [contextMenu.x, contextMenu.y, contextMenu.type, contextMenu.nodeId]);

    useEffect(() => {
        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') {
                onClose();
            }
        };
        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [onClose]);

    const handleRowHover = (id: string) => {
        setHoveredId(id);
    };

    const handleMenuMouseMove = (event: React.MouseEvent<HTMLDivElement>) => {
        const menuEl = menuRef.current;
        if (!menuEl) return;
        const rect = menuEl.getBoundingClientRect();
        menuEl.style.setProperty('--glow-x', `${event.clientX - rect.left}px`);
        menuEl.style.setProperty('--glow-y', `${event.clientY - rect.top}px`);
        menuEl.style.setProperty('--glow-opacity', '1');
    };

    const handleMenuMouseLeave = () => {
        setHoveredId(null);
        menuRef.current?.style.setProperty('--glow-opacity', '0');
    };

    const sectionTitleClass = `relative z-10 px-2.5 text-[11px] font-medium tracking-[0.02em] select-none ${
        isDark ? 'text-zinc-400/85' : 'text-zinc-500'
    }`;

    const shellClass = isDark
        ? 'bg-[#1D1E1C]/95 border-white/[0.09] shadow-[0_24px_64px_rgba(0,0,0,0.68)]'
        : 'bg-white/95 border-black/[0.08] shadow-[0_20px_50px_rgba(0,0,0,0.14)]';

    return (
        <div
            ref={menuRef}
            className={`fixed z-[150] rounded-[20px] border p-2.5 backdrop-blur-xl overflow-hidden select-none animate-in fade-in zoom-in-95 duration-150 ${shellClass} ${
                contextMenu.type === 'CANVAS' ? 'w-[248px]' : 'w-[208px]'
            }`}
            style={{
                left: pos.left,
                top: pos.top,
                '--ctx-glyph-cutout': isDark ? '#1D1E1C' : '#FFFFFF',
                '--glow-x': '50%',
                '--glow-y': '50%',
                '--glow-opacity': '0',
            } as React.CSSProperties}
            onMouseDown={(e) => e.stopPropagation()}
            onDoubleClick={(e) => e.stopPropagation()}
            onContextMenu={(e) => e.preventDefault()}
            onMouseMove={handleMenuMouseMove}
            onMouseLeave={handleMenuMouseLeave}
        >
            {/* Cursor-centered ambient glow inside the menu */}
            <div
                className="pointer-events-none absolute inset-0 rounded-[inherit] transition-opacity duration-200 ease-out"
                style={{
                    opacity: 'var(--glow-opacity, 0)' as any,
                    background: isDark
                        ? 'radial-gradient(175px circle at var(--glow-x, 50%) var(--glow-y, 50%), rgba(163, 230, 53, 0.16) 0%, rgba(132, 204, 22, 0.06) 45%, transparent 74%)'
                        : 'radial-gradient(175px circle at var(--glow-x, 50%) var(--glow-y, 50%), rgba(132, 204, 22, 0.14) 0%, rgba(163, 230, 53, 0.05) 45%, transparent 74%)',
                }}
            />
            {/* Cursor-centered 1px rim highlight so whichever edge the cursor approaches catches the glow */}
            <div
                className="pointer-events-none absolute inset-0 rounded-[inherit] p-[1px] transition-opacity duration-200 ease-out"
                style={{
                    opacity: 'var(--glow-opacity, 0)' as any,
                    background: isDark
                        ? 'radial-gradient(150px circle at var(--glow-x, 50%) var(--glow-y, 50%), rgba(163, 230, 53, 0.58) 0%, rgba(132, 204, 22, 0.18) 45%, transparent 72%)'
                        : 'radial-gradient(150px circle at var(--glow-x, 50%) var(--glow-y, 50%), rgba(101, 163, 13, 0.48) 0%, rgba(132, 204, 22, 0.14) 45%, transparent 72%)',
                    WebkitMask: 'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)',
                    WebkitMaskComposite: 'xor',
                    maskComposite: 'exclude',
                }}
            />

            {contextMenu.type === 'NODE' && contextMenu.nodeId && (
                <div className="flex flex-col gap-0.5">
                    <div className={`${sectionTitleClass} pt-1 pb-1.5`}>节点操作</div>
                    {contextMenu.nodeType === NodeType.GROUP ? (
                        <MenuRow
                            id="node-ungroup"
                            icon={<Icons.LayoutGrid size={15} />}
                            label="取消分组"
                            description="解散当前分组容器"
                            isDark={isDark}
                            isHovered={hoveredId === 'node-ungroup'}
                            onHover={handleRowHover}
                            onClick={() => {
                                onUngroup();
                                onClose();
                            }}
                        />
                    ) : (
                        <>
                            <MenuRow
                                id="node-copy"
                                icon={<Icons.Copy size={15} />}
                                label="复制"
                                description="复制选中节点"
                                isDark={isDark}
                                isHovered={hoveredId === 'node-copy'}
                                onHover={handleRowHover}
                                onClick={() => {
                                    onCopy();
                                    onClose();
                                }}
                            />
                            {contextMenu.nodeType === NodeType.ORIGINAL_IMAGE && (
                                <MenuRow
                                    id="node-replace"
                                    icon={<Icons.Upload size={15} />}
                                    label="替换图片"
                                    description="从本地重新选择图片"
                                    isDark={isDark}
                                    isHovered={hoveredId === 'node-replace'}
                                    onHover={handleRowHover}
                                    onClick={() => {
                                        onReplaceImage(contextMenu.nodeId!);
                                        onClose();
                                    }}
                                />
                            )}
                            {contextMenu.nodeType !== NodeType.AUDIO && (
                                <MenuRow
                                    id="node-copy-image"
                                    icon={<ImageCardGlyphIcon />}
                                    label="复制图片数据"
                                    description="复制原图到系统剪贴板"
                                    isDark={isDark}
                                    isHovered={hoveredId === 'node-copy-image'}
                                    onHover={handleRowHover}
                                    onClick={() => {
                                        if (contextMenu.nodeId) onCopyImageData(contextMenu.nodeId);
                                        onClose();
                                    }}
                                />
                            )}
                        </>
                    )}
                    <div
                        className={`relative z-10 h-px my-1.5 mx-2 ${
                            isDark ? 'bg-white/[0.07]' : 'bg-black/[0.06]'
                        }`}
                    />
                    <MenuRow
                        id="node-delete"
                        icon={<Icons.Trash2 size={15} />}
                        label="删除"
                        description="移除当前节点"
                        danger
                        isDark={isDark}
                        isHovered={hoveredId === 'node-delete'}
                        onHover={handleRowHover}
                        onClick={() => {
                            if (contextMenu.nodeId) onDelete(contextMenu.nodeId);
                            onClose();
                        }}
                    />
                </div>
            )}

            {contextMenu.type === 'CANVAS' && (
                <div className="flex flex-col gap-0.5">
                    <div className={`${sectionTitleClass} pt-1 pb-1.5`}>生成</div>
                    <MenuRow
                        id="gen-text"
                        icon={<TextGlyphIcon />}
                        label="文本"
                        description="提示词优化、创意描述"
                        isDark={isDark}
                        isHovered={hoveredId === 'gen-text'}
                        onHover={handleRowHover}
                        onClick={() => {
                            onAddNode(NodeType.CREATIVE_DESC, contextMenu.worldX, contextMenu.worldY);
                            onClose();
                        }}
                    />
                    <MenuRow
                        id="gen-image"
                        icon={<ImageCardGlyphIcon />}
                        label="图片"
                        description="宣传图、海报、封面"
                        isDark={isDark}
                        isHovered={hoveredId === 'gen-image'}
                        onHover={handleRowHover}
                        onClick={() => {
                            onAddNode(NodeType.TEXT_TO_IMAGE, contextMenu.worldX, contextMenu.worldY);
                            onClose();
                        }}
                    />
                    <MenuRow
                        id="gen-video"
                        icon={<VideoPlayGlyphIcon />}
                        label="视频"
                        description="分镜、动画、短片"
                        isDark={isDark}
                        isHovered={hoveredId === 'gen-video'}
                        onHover={handleRowHover}
                        onClick={() => {
                            onAddNode(NodeType.TEXT_TO_VIDEO, contextMenu.worldX, contextMenu.worldY);
                            onClose();
                        }}
                    />
                    <MenuRow
                        id="gen-audio"
                        icon={<Icons.Music2 size={15} />}
                        label="音频"
                        description="配音、音效、音乐"
                        isDark={isDark}
                        isHovered={hoveredId === 'gen-audio'}
                        onHover={handleRowHover}
                        onClick={() => {
                            onAddNode(NodeType.AUDIO, contextMenu.worldX, contextMenu.worldY);
                            onClose();
                        }}
                    />

                    <div className={`${sectionTitleClass} pt-3 pb-1.5`}>资源</div>
                    <MenuRow
                        id="res-upload"
                        icon={<Icons.Upload size={15} />}
                        label="上传"
                        description="导入图片、视频、音频"
                        isDark={isDark}
                        isHovered={hoveredId === 'res-upload'}
                        onHover={handleRowHover}
                        onClick={() => {
                            if (onUploadMedia) {
                                onUploadMedia({ x: contextMenu.worldX, y: contextMenu.worldY });
                            }
                            onClose();
                        }}
                    />

                    <div className={`${sectionTitleClass} pt-3 pb-1.5`}>工具</div>
                    <MenuRow
                        id="tool-paste"
                        icon={<Icons.Copy size={15} />}
                        label="粘贴"
                        description="粘贴已复制的节点"
                        disabled={!hasCopiedData}
                        isDark={isDark}
                        isHovered={hoveredId === 'tool-paste'}
                        onHover={handleRowHover}
                        onClick={() => {
                            onPaste({ x: contextMenu.worldX, y: contextMenu.worldY });
                            onClose();
                        }}
                    />
                    {onAutoLayout && (
                        <MenuRow
                            id="tool-layout"
                            icon={<Icons.LayoutGrid size={15} />}
                            label="整理画布"
                            description="自动对齐并排布节点"
                            isDark={isDark}
                            isHovered={hoveredId === 'tool-layout'}
                            onHover={handleRowHover}
                            onClick={() => {
                                onAutoLayout();
                                onClose();
                            }}
                        />
                    )}
                </div>
            )}
        </div>
    );
};
