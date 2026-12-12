import React, { useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { NodeInputMedia } from '../../../types';
import { Icons } from '../../Icons';
import { type Sd2AssetItem } from '../../../services/mode/video/sd2Assets';
import { PromptExpandModal } from './PromptExpandModal';

export interface RichPromptEditorHandle {
    insertText: (text: string) => void;
    getCursorIndex: () => number | null;
    getValue: () => string;
}

export interface RichPromptEditorProps {
    value: string;
    onChange: (val: string) => void;
    onBlur?: (val: string) => void;
    placeholder?: string;
    expandTitle?: string;
    isDark: boolean;
    inputs?: NodeInputMedia[];
    assetLibrary?: Sd2AssetItem[];
}

interface ConnectedMediaItem {
    index: number;
    kind: 'image' | 'video' | 'audio';
    order: number;
    token: string;
    refKey: string;
    badge: string;
    label: string;
    src: string;
    audioFile?: File;
}

type HoverPreviewState =
    | {
        kind: 'image';
        url: string;
        label: string;
        badge: string;
        anchorRect: { left: number; top: number; bottom: number; width: number };
    }
    | {
        kind: 'video';
        url: string;
        label: string;
        badge: string;
        anchorRect: { left: number; top: number; bottom: number; width: number };
    }
    | {
        kind: 'audio';
        url: string;
        audioFile?: File;
        label: string;
        badge: string;
        anchorRect: { left: number; top: number; bottom: number; width: number };
    };

const normalizePromptInput = (value: string): string =>
    String(value || '')
        .replace(/\u200B/g, '')
        .replace(/\u00A0/g, ' ');

const escapeHtml = (str: string): string =>
    str
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');

const getSdAssetPreviewUrl = (asset: Sd2AssetItem): string => {
    const type = String(asset.assetType || '').toLowerCase();
    const candidates =
        type === 'image'
            ? [asset.localPreviewUrl, asset.previewUrl, asset.sourceUrl]
            : [asset.localPreviewUrl, asset.previewUrl];
    for (const candidate of candidates) {
        const value = String(candidate || '').trim();
        if (value) return value;
    }
    return '';
};

const extractMentionAtCursor = (
    prompt: string,
    cursorIndex?: number | null
): { query: string; start: number; end: number } | null => {
    const text = normalizePromptInput(prompt);
    const rawCursor = typeof cursorIndex === 'number' ? cursorIndex : text.length;
    const safeCursor = Math.max(0, Math.min(rawCursor, text.length));

    let start = safeCursor;
    while (start > 0) {
        const prev = text[start - 1];
        if (prev === '@') {
            start -= 1;
            break;
        }
        if (/\s/.test(prev)) {
            return null;
        }
        start -= 1;
    }

    if (start < 0 || text[start] !== '@') return null;
    return {
        query: text.slice(start + 1, safeCursor),
        start,
        end: safeCursor,
    };
};

const formatDurationSec = (seconds: number): string => {
    if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
    const whole = Math.floor(seconds);
    const mins = Math.floor(whole / 60);
    const secs = whole % 60;
    return `${mins}:${secs.toString().padStart(2, '0')}`;
};

const parseCanonicalRef = (rawToken: string): { canonicalToken: string; refKey: string; kind: 'image' | 'video' | 'audio'; order: number } | null => {
    const match = rawToken.match(/^@(image|video|audio)\s*(\d+)$/i);
    if (!match) return null;
    const kind = match[1].toLowerCase() as 'image' | 'video' | 'audio';
    const order = parseInt(match[2], 10);
    return {
        canonicalToken: `@${kind} ${order}`,
        refKey: `${kind}:${order}`,
        kind,
        order,
    };
};

const AudioHoverPlayer: React.FC<{
    url: string;
    audioFile?: File;
    label: string;
    badge: string;
    isDark: boolean;
}> = ({ url, audioFile, label, badge, isDark }) => {
    const audioRef = useRef<HTMLAudioElement>(null);
    const [resolvedSrc, setResolvedSrc] = useState<string>('');
    const [isPlaying, setIsPlaying] = useState(false);
    const [currentTime, setCurrentTime] = useState(0);
    const [duration, setDuration] = useState(0);

    useEffect(() => {
        setIsPlaying(false);
        setCurrentTime(0);
        setDuration(0);

        if (audioFile instanceof File) {
            const objectUrl = URL.createObjectURL(audioFile);
            setResolvedSrc(objectUrl);
            return () => {
                URL.revokeObjectURL(objectUrl);
            };
        }

        if (/^(https?:|blob:|data:)/i.test(url)) {
            setResolvedSrc(url);
        } else {
            setResolvedSrc('');
        }
    }, [audioFile, url]);

    useEffect(() => {
        const audio = audioRef.current;
        if (!audio) return;

        const onTimeUpdate = () => setCurrentTime(audio.currentTime || 0);
        const onLoadedMetadata = () => setDuration(Number.isFinite(audio.duration) ? audio.duration : 0);
        const onEnded = () => setIsPlaying(false);
        const onPlay = () => setIsPlaying(true);
        const onPause = () => setIsPlaying(false);

        audio.addEventListener('timeupdate', onTimeUpdate);
        audio.addEventListener('loadedmetadata', onLoadedMetadata);
        audio.addEventListener('ended', onEnded);
        audio.addEventListener('play', onPlay);
        audio.addEventListener('pause', onPause);

        return () => {
            audio.pause();
            audio.removeEventListener('timeupdate', onTimeUpdate);
            audio.removeEventListener('loadedmetadata', onLoadedMetadata);
            audio.removeEventListener('ended', onEnded);
            audio.removeEventListener('play', onPlay);
            audio.removeEventListener('pause', onPause);
        };
    }, [resolvedSrc]);

    const togglePlay = (e: React.MouseEvent) => {
        e.stopPropagation();
        const audio = audioRef.current;
        if (!audio || !resolvedSrc) return;
        if (audio.paused) {
            void audio.play().catch(() => undefined);
        } else {
            audio.pause();
        }
    };

    const handleSeek = (e: React.ChangeEvent<HTMLInputElement>) => {
        const audio = audioRef.current;
        const nextTime = Number(e.target.value);
        setCurrentTime(nextTime);
        if (audio && Number.isFinite(nextTime)) {
            audio.currentTime = nextTime;
        }
    };

    return (
        <div
            className="w-[280px] p-3 flex flex-col gap-2.5"
            onMouseDown={(e) => e.stopPropagation()}
            onTouchStart={(e) => e.stopPropagation()}
            data-interactive="true"
        >
            <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                    <div className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${isDark ? 'bg-amber-500/15 text-amber-300' : 'bg-amber-50 text-amber-600'}`}>
                        <Icons.AudioLines size={15} />
                    </div>
                    <span className={`text-xs font-semibold truncate ${isDark ? 'text-zinc-100' : 'text-gray-900'}`}>
                        {label}
                    </span>
                </div>
                <span className={`px-1.5 py-0.5 rounded text-[10px] font-semibold shrink-0 ${isDark ? 'bg-zinc-800 text-zinc-300' : 'bg-gray-100 text-gray-600'}`}>
                    {badge}
                </span>
            </div>

            {resolvedSrc ? (
                <>
                    <audio ref={audioRef} src={resolvedSrc} preload="metadata" />
                    <div className="flex items-center gap-2.5">
                        <button
                            type="button"
                            onClick={togglePlay}
                            className="w-8 h-8 rounded-full bg-lime-500 hover:bg-lime-400 text-zinc-950 flex items-center justify-center shrink-0 transition-colors shadow-sm"
                            title={isPlaying ? '暂停' : '播放音频'}
                            data-interactive="true"
                        >
                            {isPlaying ? <Icons.Pause size={13} fill="currentColor" /> : <Icons.Play size={13} fill="currentColor" className="ml-0.5" />}
                        </button>
                        <div className="flex-1 flex flex-col gap-1 min-w-0">
                            <input
                                type="range"
                                min={0}
                                max={duration || 1}
                                step={0.1}
                                value={Math.min(currentTime, duration || 1)}
                                onChange={handleSeek}
                                onMouseDown={(e) => e.stopPropagation()}
                                className="w-full h-1.5 accent-lime-500 cursor-pointer"
                                data-interactive="true"
                            />
                            <div className={`flex justify-between text-[10px] tabular-nums ${isDark ? 'text-zinc-400' : 'text-gray-500'}`}>
                                <span>{formatDurationSec(currentTime)}</span>
                                <span>{formatDurationSec(duration)}</span>
                            </div>
                        </div>
                    </div>
                </>
            ) : (
                <div className={`text-[11px] ${isDark ? 'text-zinc-500' : 'text-gray-400'}`}>
                    当前音频暂无可播放本地源
                </div>
            )}
        </div>
    );
};

export const RichPromptEditor = React.forwardRef<RichPromptEditorHandle, RichPromptEditorProps>(({
    value,
    onChange,
    onBlur,
    placeholder,
    expandTitle = 'Edit prompt',
    isDark,
    inputs = [],
    assetLibrary = [],
}, ref) => {
    const wrapperRef = useRef<HTMLDivElement>(null);
    const divRef = useRef<HTMLDivElement>(null);
    const isComposingRef = useRef(false);
    const isFocusingRef = useRef(false);
    const hideHoverTimeoutRef = useRef<number | null>(null);
    const savedMentionRef = useRef<{ query: string; start: number; end: number } | null>(null);

    const [showPlaceholder, setShowPlaceholder] = useState(true);
    const [isExpanded, setIsExpanded] = useState(false);
    const [expandedValue, setExpandedValue] = useState('');
    const [draftValue, setDraftValue] = useState(() => normalizePromptInput(value));
    const [mentionState, setMentionState] = useState<{ query: string; start: number; end: number } | null>(null);
    const [activeMentionIdx, setActiveMentionIdx] = useState(0);
    const [hoverPreview, setHoverPreview] = useState<HoverPreviewState | null>(null);

    const draftValueRef = useRef(draftValue);
    const lastRenderedSignatureRef = useRef('');

    const connectedItems = useMemo<ConnectedMediaItem[]>(() => {
        let imageCount = 0;
        let videoCount = 0;
        let audioCount = 0;

        return (inputs || [])
            .map((input, index) => ({ input, index }))
            .sort((a, b) => {
                const getOrder = (item: typeof a) => (item.input.isAudio ? 2 : item.input.isVideo ? 1 : 0);
                return getOrder(a) - getOrder(b) || a.index - b.index;
            })
            .map(({ input, index }) => {
                if (input.isAudio) {
                    audioCount++;
                    return {
                        index,
                        kind: 'audio' as const,
                        order: audioCount,
                        token: `@audio ${audioCount}`,
                        refKey: `audio:${audioCount}`,
                        badge: `音${audioCount}`,
                        label: input.title?.trim() || `音频 ${audioCount}`,
                        src: input.src,
                        audioFile: input.audioFile,
                    };
                }
                if (input.isVideo) {
                    videoCount++;
                    return {
                        index,
                        kind: 'video' as const,
                        order: videoCount,
                        token: `@video ${videoCount}`,
                        refKey: `video:${videoCount}`,
                        badge: `视${videoCount}`,
                        label: input.title?.trim() || `视频 ${videoCount}`,
                        src: input.src,
                    };
                }
                imageCount++;
                return {
                    index,
                    kind: 'image' as const,
                    order: imageCount,
                    token: `@image ${imageCount}`,
                    refKey: `image:${imageCount}`,
                    badge: `图${imageCount}`,
                    label: input.title?.trim() || `图片 ${imageCount}`,
                    src: input.src,
                };
            });
    }, [inputs]);

    const refLookup = useMemo(() => {
        const map = new Map<string, ConnectedMediaItem>();
        for (const item of connectedItems) {
            map.set(item.refKey, item);
        }
        return map;
    }, [connectedItems]);

    const assetLookup = useMemo(() => {
        const map = new Map<string, Sd2AssetItem>();
        for (const item of assetLibrary) {
            const key = String(item.assetId || '').trim().toLowerCase();
            if (key && !map.has(key)) {
                map.set(key, item);
            }
        }
        return map;
    }, [assetLibrary]);

    const mediaSignature = useMemo(() => {
        const connSig = connectedItems.map((i) => `${i.refKey}:${i.label}:${i.src}`).join('|');
        const assetSig = assetLibrary.map((a) => `${a.assetId}:${getSdAssetPreviewUrl(a)}`).join('|');
        return `${isDark ? 'd' : 'l'}::${connSig}::${assetSig}`;
    }, [assetLibrary, connectedItems, isDark]);

    const createMediaChipHtml = useCallback((rawToken: string): string => {
        const parsed = parseCanonicalRef(rawToken);
        if (!parsed) {
            const safe = escapeHtml(rawToken);
            return `<span class="inline-flex items-center justify-center h-7 px-2.5 mx-1 rounded-lg bg-lime-500/15 text-lime-300 border border-lime-500/30 font-semibold text-[13px] leading-none align-middle select-none chip" contenteditable="false" data-value="${safe}">${safe}</span>\u200B`;
        }

        const item = refLookup.get(parsed.refKey);
        const safeToken = escapeHtml(parsed.canonicalToken);
        const safeRefKey = escapeHtml(parsed.refKey);

        if (parsed.kind === 'image') {
            const thumbSrc = item?.src ? escapeHtml(item.src) : '';
            const badge = escapeHtml(item?.badge || `图${parsed.order}`);
            const titleAttr = escapeHtml(item?.label || `图片 ${parsed.order}`);
            const boxClass = isDark
                ? 'bg-[#18181B] border-white/15 hover:border-lime-400/70'
                : 'bg-gray-100 border-gray-300 hover:border-lime-500';
            const inner = thumbSrc
                ? `<img src="${thumbSrc}" alt="${titleAttr}" draggable="false" class="w-full h-full object-cover pointer-events-none" />`
                : `<svg viewBox="0 0 24 24" class="w-3.5 h-3.5 text-zinc-400 pointer-events-none" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m21 15-5-5L5 21"/></svg>`;
            return `<span class="relative inline-flex items-center justify-center w-8 h-8 mx-1 rounded-lg border overflow-hidden align-middle select-none chip cursor-zoom-in transition-colors ${boxClass}" contenteditable="false" data-value="${safeToken}" data-ref-key="${safeRefKey}" title="${titleAttr}">${inner}<span class="absolute bottom-0 right-0 px-1 rounded-tl bg-black/75 text-white text-[9px] font-bold leading-[12px] pointer-events-none">${badge}</span></span>\u200B`;
        }

        if (parsed.kind === 'video') {
            const label = escapeHtml(item?.label || `视频 ${parsed.order}`);
            const badge = escapeHtml(item?.badge || `视${parsed.order}`);
            const pillClass = isDark
                ? 'bg-emerald-500/12 text-emerald-200 border-emerald-500/30 hover:border-lime-400/70'
                : 'bg-emerald-50 text-emerald-800 border-emerald-300 hover:border-lime-500';
            const iconSvg = `<svg viewBox="0 0 24 24" class="w-4 h-4 shrink-0 opacity-85 pointer-events-none" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="4" width="20" height="16" rx="2"/><path d="m10 9 5 3-5 3z"/></svg>`;
            return `<span class="inline-flex items-center gap-1.5 h-8 px-2.5 mx-1 rounded-lg border text-[13px] leading-none font-medium align-middle select-none chip cursor-pointer transition-colors ${pillClass}" contenteditable="false" data-value="${safeToken}" data-ref-key="${safeRefKey}" title="${label}">${iconSvg}<span class="max-w-[110px] truncate pointer-events-none">${label}</span><span class="text-[11px] opacity-70 font-semibold pointer-events-none">${badge}</span></span>\u200B`;
        }

        const label = escapeHtml(item?.label || `音频 ${parsed.order}`);
        const badge = escapeHtml(item?.badge || `音${parsed.order}`);
        const pillClass = isDark
            ? 'bg-amber-500/12 text-amber-200 border-amber-500/30 hover:border-lime-400/70'
            : 'bg-amber-50 text-amber-800 border-amber-300 hover:border-lime-500';
        const audioSvg = `<svg viewBox="0 0 24 24" class="w-4 h-4 shrink-0 opacity-90 pointer-events-none" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M2 10v3"/><path d="M6 6v11"/><path d="M10 3v18"/><path d="M14 8v7"/><path d="M18 5v13"/><path d="M22 10v3"/></svg>`;
        return `<span class="inline-flex items-center gap-1.5 h-8 px-2.5 mx-1 rounded-lg border text-[13px] leading-none font-medium align-middle select-none chip cursor-pointer transition-colors ${pillClass}" contenteditable="false" data-value="${safeToken}" data-ref-key="${safeRefKey}" title="${label}">${audioSvg}<span class="max-w-[120px] truncate pointer-events-none">${label}</span><span class="text-[11px] opacity-70 font-semibold pointer-events-none">${badge}</span></span>\u200B`;
    }, [isDark, refLookup]);

    const createAssetChipHtml = useCallback((text: string): string => {
        const safeToken = escapeHtml(text);
        const assetId = String(text || '').replace(/^asset:\/\//i, '').trim();
        const asset = assetLookup.get(assetId.toLowerCase());
        const previewUrl = asset ? getSdAssetPreviewUrl(asset) : '';
        const safeAssetId = escapeHtml(assetId);
        const safePreviewUrl = previewUrl ? escapeHtml(previewUrl) : '';
        const boxClass = isDark
            ? 'bg-[#18181B] border-lime-500/35 hover:border-lime-400/80'
            : 'bg-lime-50 border-lime-300 hover:border-lime-500';
        const thumbHtml = previewUrl
            ? `<img src="${safePreviewUrl}" alt="" draggable="false" class="w-full h-full object-cover pointer-events-none" />`
            : '<span class="text-[8px] font-bold text-zinc-400 pointer-events-none">ASSET</span>';

        return `<span class="inline-flex items-center justify-center w-8 h-8 mx-1 rounded-lg border overflow-hidden align-middle select-none chip cursor-zoom-in transition-colors ${boxClass}" contenteditable="false" data-value="${safeToken}" data-asset-id="${safeAssetId}" data-preview-url="${safePreviewUrl}">${thumbHtml}</span>\u200B`;
    }, [assetLookup, isDark]);

    const createChipHtml = useCallback((text: string): string => {
        if (text.toLowerCase().startsWith('asset://')) {
            return createAssetChipHtml(text);
        }
        return createMediaChipHtml(text);
    }, [createAssetChipHtml, createMediaChipHtml]);

    useEffect(() => {
        draftValueRef.current = draftValue;
        setShowPlaceholder(!draftValue || draftValue.trim().length === 0);
    }, [draftValue]);

    const getPlainText = (node: Node): string => {
        let text = '';
        node.childNodes.forEach((child) => {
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

    const getCursorIndex = useCallback((): number | null => {
        const div = divRef.current;
        const sel = window.getSelection();
        if (!div || !sel || sel.rangeCount === 0) return null;

        const range = sel.getRangeAt(0);
        if (!div.contains(range.startContainer)) return null;

        const preRange = range.cloneRange();
        preRange.selectNodeContents(div);
        preRange.setEnd(range.startContainer, range.startOffset);
        return getPlainText(preRange.cloneContents()).length;
    }, []);

    const parseTextToHtml = useCallback((text: string) => {
        if (!text) return '';
        const regex = /(asset:\/\/[^\s]+|@(?:image|video|audio)\s*\d+)/gi;

        return text.split(regex).map((part) => {
            if (/^asset:\/\/[^\s]+$/i.test(part) || /^@(?:image|video|audio)\s*\d+$/i.test(part)) {
                return createChipHtml(part);
            }
            return escapeHtml(part);
        }).join('').replace(/\n/g, '<br>');
    }, [createChipHtml]);

    const syncDomToValue = useCallback((nextValue: string, preserveSelection = false, forceRewrite = false) => {
        const div = divRef.current;
        if (!div) {
            setShowPlaceholder(!nextValue || nextValue.trim().length === 0);
            return;
        }

        const normalizedValue = normalizePromptInput(nextValue);
        const currentText = normalizePromptInput(getPlainText(div));
        const normalizedCurrent = currentText.replace(/\s+/g, ' ').trim();
        const comparableValue = normalizedValue.replace(/\s+/g, ' ').trim();
        const shouldRewriteDom = forceRewrite || normalizedCurrent !== comparableValue || (!normalizedValue && div.innerHTML !== '');

        if (shouldRewriteDom) {
            div.innerHTML = normalizedValue ? parseTextToHtml(normalizedValue) : '';
            lastRenderedSignatureRef.current = mediaSignature;
        }

        if (preserveSelection && document.activeElement === div) {
            const sel = window.getSelection();
            if (sel) {
                const range = document.createRange();
                range.selectNodeContents(div);
                range.collapse(false);
                sel.removeAllRanges();
                sel.addRange(range);
            }
        }

        setShowPlaceholder(!normalizedValue || normalizedValue.trim().length === 0);
    }, [mediaSignature, parseTextToHtml]);

    useEffect(() => {
        const normalizedValue = normalizePromptInput(value);
        if (normalizedValue !== draftValueRef.current) {
            setDraftValue(normalizedValue);
            draftValueRef.current = normalizedValue;
        }

        const div = divRef.current;
        if (!div) {
            setShowPlaceholder(!normalizedValue || normalizedValue.trim().length === 0);
            return;
        }

        const currentText = normalizePromptInput(getPlainText(div));
        const isFocused = document.activeElement === div;
        const hasRenderableTokens = /(asset:\/\/[^\s]+|@(?:image|video|audio)\s*\d+)/i.test(normalizedValue);
        const domLooksEmpty = currentText.length === 0;
        const normalizedCurrent = currentText.replace(/\s+/g, ' ').trim();
        const comparableValue = normalizedValue.replace(/\s+/g, ' ').trim();
        const signatureChanged = hasRenderableTokens && lastRenderedSignatureRef.current !== mediaSignature;

        if ((normalizedCurrent !== comparableValue && (!isFocused || hasRenderableTokens || domLooksEmpty)) || signatureChanged) {
            syncDomToValue(normalizedValue, isFocused, signatureChanged);
            return;
        }

        setShowPlaceholder(!normalizedValue || normalizedValue.trim().length === 0);
    }, [mediaSignature, syncDomToValue, value]);

    const insertAtCursor = useCallback((content: string, isHtml: boolean) => {
        const div = divRef.current;
        if (!div) return;

        const sel = window.getSelection();
        if (!sel) return;

        let range: Range;
        if (sel.rangeCount > 0) {
            range = sel.getRangeAt(0);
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

        const newText = getPlainText(div);
        setDraftValue(newText);
        draftValueRef.current = newText;
        onChange(newText);
        setShowPlaceholder(!newText || newText.trim().length === 0);
    }, [onChange]);

    useImperativeHandle(ref, () => ({
        insertText: (text: string) => {
            if (divRef.current) {
                divRef.current.focus();
                window.setTimeout(() => {
                    if (text.startsWith('@') || text.toLowerCase().startsWith('asset://')) {
                        insertAtCursor(createChipHtml(text), true);
                    } else {
                        insertAtCursor(text, false);
                    }
                    setMentionState(null);
                }, 0);
            }
        },
        getCursorIndex,
        getValue: () => normalizePromptInput(divRef.current ? getPlainText(divRef.current) : draftValueRef.current),
    }), [createChipHtml, getCursorIndex, insertAtCursor]);

    const updateMentionFromCaret = useCallback((nextText?: string) => {
        const text = normalizePromptInput(nextText ?? (divRef.current ? getPlainText(divRef.current) : draftValueRef.current));
        const cursor = getCursorIndex();
        if (cursor === null) {
            setMentionState(null);
            savedMentionRef.current = null;
            return;
        }
        const mention = extractMentionAtCursor(text, cursor);
        savedMentionRef.current = mention;
        setMentionState(mention);
        setActiveMentionIdx(0);
    }, [getCursorIndex]);

    const filteredConnected = useMemo(() => {
        if (!mentionState) return [];
        const q = mentionState.query.trim().toLowerCase();
        if (!q) return connectedItems;
        return connectedItems.filter((item) =>
            [item.label, item.badge, item.token, item.kind]
                .some((field) => field.toLowerCase().includes(q))
        );
    }, [connectedItems, mentionState]);

    const filteredSdAssets = useMemo(() => {
        if (!mentionState || assetLibrary.length === 0) return [];
        const q = mentionState.query.trim().toLowerCase();
        if (!q) return assetLibrary;
        return assetLibrary.filter((item) =>
            [item.assetId, item.localFileName, item.assetType, item.status]
                .map((v) => String(v || '').toLowerCase())
                .some((v) => v.includes(q))
        );
    }, [assetLibrary, mentionState]);

    const applyMentionReplacement = useCallback((replacementToken: string) => {
        const current = normalizePromptInput(divRef.current ? getPlainText(divRef.current) : draftValueRef.current);
        const mention = savedMentionRef.current || mentionState;
        let nextPrompt: string;
        if (mention && mention.start <= current.length) {
            const end = Math.min(current.length, mention.end);
            const trailing = current.slice(end);
            const spacer = trailing.startsWith(' ') || trailing.length === 0 ? (trailing.length === 0 ? ' ' : '') : ' ';
            nextPrompt = `${current.slice(0, mention.start)}${replacementToken}${spacer}${trailing}`;
        } else {
            nextPrompt = current.trim() ? `${current}${current.endsWith(' ') ? '' : ' '}${replacementToken} ` : `${replacementToken} `;
        }

        const normalizedNext = normalizePromptInput(nextPrompt);
        setDraftValue(normalizedNext);
        draftValueRef.current = normalizedNext;
        onChange(normalizedNext);
        setMentionState(null);
        savedMentionRef.current = null;

        if (divRef.current) {
            divRef.current.focus();
            syncDomToValue(normalizedNext, true, true);
        }
    }, [mentionState, onChange, syncDomToValue]);

    useEffect(() => {
        if (!mentionState) return;
        const handleOutside = (event: MouseEvent) => {
            if (wrapperRef.current && !wrapperRef.current.contains(event.target as Node)) {
                setMentionState(null);
            }
        };
        document.addEventListener('mousedown', handleOutside, true);
        return () => document.removeEventListener('mousedown', handleOutside, true);
    }, [mentionState]);

    const handleInput = (e: React.FormEvent<HTMLDivElement>) => {
        if (isComposingRef.current) return;
        const newText = getPlainText(e.currentTarget);
        setDraftValue(newText);
        draftValueRef.current = newText;
        onChange(newText);
        setShowPlaceholder(newText.trim().length === 0);
        updateMentionFromCaret(newText);
    };

    const handlePaste = (e: React.ClipboardEvent<HTMLDivElement>) => {
        e.preventDefault();
        const text = e.clipboardData.getData('text/plain');
        insertAtCursor(text, false);
        updateMentionFromCaret();
    };

    const handleKeyDown = (e: React.KeyboardEvent) => {
        e.stopPropagation();

        if (mentionState) {
            if (e.key === 'Escape') {
                e.preventDefault();
                setMentionState(null);
                return;
            }
            if (filteredConnected.length > 0) {
                if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    setActiveMentionIdx((prev) => (prev + 1) % filteredConnected.length);
                    return;
                }
                if (e.key === 'ArrowUp') {
                    e.preventDefault();
                    setActiveMentionIdx((prev) => (prev - 1 + filteredConnected.length) % filteredConnected.length);
                    return;
                }
                if (e.key === 'Enter' || e.key === 'Tab') {
                    e.preventDefault();
                    const chosen = filteredConnected[activeMentionIdx] || filteredConnected[0];
                    if (chosen) {
                        applyMentionReplacement(chosen.token);
                    }
                    return;
                }
            }
        }

        if (e.key === 'Backspace' || e.key === 'Delete') {
            const sel = window.getSelection();
            if (sel && sel.rangeCount > 0) {
                const range = sel.getRangeAt(0);
                const container = range.startContainer;

                if (container.nodeType === Node.TEXT_NODE && container.textContent === '\u200B') {
                    const prev = container.previousSibling as HTMLElement;
                    if (prev && prev.classList?.contains('chip')) {
                        e.preventDefault();
                        prev.parentNode?.removeChild(prev);
                        container.parentNode?.removeChild(container);
                        const newText = getPlainText(divRef.current!);
                        setDraftValue(newText);
                        draftValueRef.current = newText;
                        onChange(newText);
                        setShowPlaceholder(newText.trim().length === 0);

                        window.setTimeout(() => {
                            if (divRef.current) {
                                const newRange = document.createRange();
                                newRange.selectNodeContents(divRef.current);
                                newRange.collapse(false);
                                sel.removeAllRanges();
                                sel.addRange(newRange);
                            }
                            updateMentionFromCaret(newText);
                        }, 0);
                        return;
                    }
                }
            }
            window.setTimeout(() => {
                if (divRef.current) {
                    const text = getPlainText(divRef.current);
                    setShowPlaceholder(text.trim().length === 0);
                    updateMentionFromCaret(text);
                }
            }, 0);
        }
    };

    const handleCompositionStart = () => {
        isComposingRef.current = true;
    };

    const handleCompositionEnd = (e: React.CompositionEvent<HTMLDivElement>) => {
        isComposingRef.current = false;
        const newText = getPlainText(e.currentTarget);
        setDraftValue(newText);
        draftValueRef.current = newText;
        onChange(newText);
        setShowPlaceholder(newText.trim().length === 0);
        updateMentionFromCaret(newText);
    };

    const handleFocus = () => {
        isFocusingRef.current = true;
        window.setTimeout(() => {
            isFocusingRef.current = false;
        }, 300);
    };

    const handleBlur = () => {
        if (isFocusingRef.current) {
            divRef.current?.focus();
            return;
        }
        const normalizedValue = normalizePromptInput(divRef.current ? getPlainText(divRef.current) : draftValueRef.current);
        setDraftValue(normalizedValue);
        draftValueRef.current = normalizedValue;
        syncDomToValue(normalizedValue, false);
        onBlur?.(normalizedValue);
    };

    const openExpandedEditor = () => {
        const currentValue = normalizePromptInput(divRef.current ? getPlainText(divRef.current) : draftValueRef.current);
        setExpandedValue(currentValue);
        setIsExpanded(true);
    };

    const closeExpandedEditor = () => {
        setIsExpanded(false);
        const normalizedValue = normalizePromptInput(expandedValue);
        setDraftValue(normalizedValue);
        draftValueRef.current = normalizedValue;
        onChange(normalizedValue);
        onBlur?.(normalizedValue);
    };

    const handleExpandedChange = (nextValue: string) => {
        const normalizedValue = normalizePromptInput(nextValue);
        setExpandedValue(nextValue);
        setDraftValue(normalizedValue);
        draftValueRef.current = normalizedValue;
        onChange(normalizedValue);
    };

    const cancelHideHover = useCallback(() => {
        if (hideHoverTimeoutRef.current !== null) {
            window.clearTimeout(hideHoverTimeoutRef.current);
            hideHoverTimeoutRef.current = null;
        }
    }, []);

    const scheduleHideHover = useCallback(() => {
        cancelHideHover();
        hideHoverTimeoutRef.current = window.setTimeout(() => {
            setHoverPreview(null);
        }, 180);
    }, [cancelHideHover]);

    useEffect(() => {
        return () => cancelHideHover();
    }, [cancelHideHover]);

    useEffect(() => {
        const div = divRef.current;
        if (!div) return;

        const handleMouseOver = (event: MouseEvent) => {
            const target = event.target instanceof HTMLElement ? event.target : null;
            const chip = target?.closest('.chip[data-ref-key], .chip[data-asset-id]') as HTMLElement | null;
            if (!chip) return;

            cancelHideHover();
            const rect = chip.getBoundingClientRect();
            const anchorRect = { left: rect.left, top: rect.top, bottom: rect.bottom, width: rect.width };

            const refKey = chip.dataset.refKey;
            if (refKey) {
                const item = refLookup.get(refKey);
                if (!item) return;
                if (item.kind === 'audio') {
                    setHoverPreview({
                        kind: 'audio',
                        url: item.src,
                        audioFile: item.audioFile,
                        label: item.label,
                        badge: item.badge,
                        anchorRect,
                    });
                } else if (item.kind === 'video') {
                    setHoverPreview({
                        kind: 'video',
                        url: item.src,
                        label: item.label,
                        badge: item.badge,
                        anchorRect,
                    });
                } else if (item.src) {
                    setHoverPreview({
                        kind: 'image',
                        url: item.src,
                        label: item.label,
                        badge: item.badge,
                        anchorRect,
                    });
                }
                return;
            }

            const assetUrl = String(chip.dataset.previewUrl || '').trim();
            const assetId = String(chip.dataset.assetId || '').trim();
            if (assetUrl) {
                setHoverPreview({
                    kind: 'image',
                    url: assetUrl,
                    label: assetId || '资产预览',
                    badge: 'ASSET',
                    anchorRect,
                });
            }
        };

        const handleMouseOut = (event: MouseEvent) => {
            const target = event.target instanceof HTMLElement ? event.target : null;
            const chip = target?.closest('.chip[data-ref-key], .chip[data-asset-id]') as HTMLElement | null;
            if (!chip) return;
            const related = event.relatedTarget instanceof HTMLElement ? event.relatedTarget : null;
            if (related && chip.contains(related)) return;
            scheduleHideHover();
        };

        div.addEventListener('mouseover', handleMouseOver);
        div.addEventListener('mouseout', handleMouseOut);
        return () => {
            div.removeEventListener('mouseover', handleMouseOver);
            div.removeEventListener('mouseout', handleMouseOut);
        };
    }, [cancelHideHover, refLookup, scheduleHideHover]);

    const hoverPopoverPosition = useMemo(() => {
        if (!hoverPreview || typeof window === 'undefined') return null;
        const maxW = hoverPreview.kind === 'audio' ? 284 : 268;
        const left = Math.min(
            Math.max(12, hoverPreview.anchorRect.left + hoverPreview.anchorRect.width / 2 - maxW / 2),
            window.innerWidth - maxW - 12
        );
        const preferAbove = hoverPreview.anchorRect.top > 240;
        const top = preferAbove ? hoverPreview.anchorRect.top - 10 : hoverPreview.anchorRect.bottom + 10;
        return { left, top, preferAbove };
    }, [hoverPreview]);

    const textColor = isDark ? 'text-zinc-100' : 'text-gray-900';
    const hasMentionOptions = filteredConnected.length > 0 || filteredSdAssets.length > 0;

    return (
        <div
            ref={wrapperRef}
            className="relative w-full min-h-[188px] group/input flex flex-col overflow-visible"
            onWheel={(e) => e.stopPropagation()}
            onMouseDown={(e) => e.stopPropagation()}
            onTouchStart={(e) => e.stopPropagation()}
            data-interactive="true"
        >
            <button
                type="button"
                title="展开编辑"
                aria-label="展开编辑"
                className={`absolute right-4 top-4 z-30 flex h-8 w-8 items-center justify-center rounded-lg transition-colors ${
                    isDark
                        ? 'text-zinc-500 hover:bg-white/[0.08] hover:text-zinc-200'
                        : 'text-gray-400 hover:bg-black/[0.06] hover:text-gray-700'
                }`}
                onMouseDown={(event) => {
                    event.preventDefault();
                    event.stopPropagation();
                }}
                onClick={(event) => {
                    event.stopPropagation();
                    openExpandedEditor();
                }}
                onTouchEnd={(event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    openExpandedEditor();
                }}
                data-interactive="true"
            >
                <Icons.Maximize2 size={18} />
            </button>

            <div
                ref={divRef}
                className={`w-full flex-1 text-[18px] font-sans leading-relaxed outline-none overflow-y-auto max-h-[280px] ${textColor} relative z-10 ${isDark ? 'node-scroll-dark' : 'node-scroll'} editable-input ${isDark ? 'editable-input-dark' : 'editable-input-light'} ${showPlaceholder ? 'editable-input-placeholder-visible' : ''}`}
                contentEditable
                data-placeholder={placeholder || ''}
                onInput={handleInput}
                onKeyDown={handleKeyDown}
                onKeyUp={() => {
                    if (!isComposingRef.current) updateMentionFromCaret();
                }}
                onMouseUp={() => updateMentionFromCaret()}
                onPaste={handlePaste}
                onCompositionStart={handleCompositionStart}
                onCompositionEnd={handleCompositionEnd}
                onFocus={handleFocus}
                onBlur={handleBlur}
                onTouchEnd={(e) => {
                    e.stopPropagation();
                    window.setTimeout(() => {
                        if (divRef.current && document.activeElement !== divRef.current) {
                            divRef.current.focus();
                        }
                    }, 10);
                }}
                suppressContentEditableWarning
                spellCheck={false}
                style={{ whiteSpace: 'pre-wrap', minHeight: '104px', paddingRight: '44px', cursor: 'text', WebkitUserSelect: 'text', userSelect: 'text' }}
            />

            {/* @ Mention Popover */}
            {mentionState && (
                <div
                    className={`absolute bottom-full left-3 mb-2 w-[360px] max-w-[calc(100%-24px)] rounded-2xl border shadow-2xl overflow-hidden z-[120] animate-in fade-in slide-in-from-bottom-1 duration-150 ${
                        isDark
                            ? 'bg-[#202023] border-white/[0.10] shadow-[0_20px_56px_rgba(0,0,0,0.75)]'
                            : 'bg-white border-gray-200 shadow-[0_20px_50px_rgba(0,0,0,0.16)]'
                    }`}
                    onMouseDown={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                    }}
                    onTouchStart={(e) => e.stopPropagation()}
                    onWheel={(e) => e.stopPropagation()}
                    data-interactive="true"
                >
                    <div className={`px-3 py-2 border-b flex items-center justify-between text-[11px] font-semibold ${
                        isDark ? 'border-white/[0.07] text-zinc-400 bg-[#19191C]' : 'border-gray-100 text-gray-500 bg-gray-50/70'
                    }`}>
                        <span>引用连线素材</span>
                        <span className="text-[10px] opacity-70">↑↓ 选择 · Enter 插入</span>
                    </div>

                    {hasMentionOptions ? (
                        <div className="max-h-64 overflow-y-auto custom-scrollbar p-1.5 space-y-1">
                            {filteredConnected.map((item, idx) => {
                                const isActive = idx === activeMentionIdx;
                                return (
                                    <button
                                        key={`${item.refKey}-${item.index}`}
                                        type="button"
                                        onMouseDown={(e) => {
                                            e.preventDefault();
                                            e.stopPropagation();
                                        }}
                                        onClick={() => applyMentionReplacement(item.token)}
                                        onTouchEnd={(e) => {
                                            e.preventDefault();
                                            e.stopPropagation();
                                            applyMentionReplacement(item.token);
                                        }}
                                        onMouseEnter={() => setActiveMentionIdx(idx)}
                                        className={`w-full px-2.5 py-2 rounded-xl flex items-center gap-2.5 text-left transition-colors ${
                                            isActive
                                                ? (isDark ? 'bg-lime-500/15 text-white' : 'bg-lime-50 text-gray-900')
                                                : (isDark ? 'text-zinc-200 hover:bg-white/[0.05]' : 'text-gray-800 hover:bg-gray-50')
                                        }`}
                                        data-interactive="true"
                                    >
                                        <div className={`w-9 h-9 rounded-lg border overflow-hidden shrink-0 flex items-center justify-center ${
                                            isDark ? 'bg-[#17171A] border-white/[0.08]' : 'bg-gray-100 border-gray-200'
                                        }`}>
                                            {item.kind === 'audio' ? (
                                                <Icons.AudioLines size={16} className={isDark ? 'text-amber-300' : 'text-amber-600'} />
                                            ) : item.kind === 'video' ? (
                                                <video
                                                    src={item.src}
                                                    className="w-full h-full object-cover pointer-events-none"
                                                    muted
                                                    playsInline
                                                    preload="metadata"
                                                />
                                            ) : (
                                                <img
                                                    src={item.src}
                                                    alt={item.label}
                                                    className="w-full h-full object-cover pointer-events-none"
                                                    loading="lazy"
                                                />
                                            )}
                                        </div>
                                        <div className="min-w-0 flex-1">
                                            <div className="text-xs font-semibold truncate">{item.label}</div>
                                            <div className={`text-[10px] truncate ${isDark ? 'text-zinc-500' : 'text-gray-400'}`}>
                                                {item.kind === 'audio' ? '音频素材' : item.kind === 'video' ? '视频素材' : '图片素材'}
                                            </div>
                                        </div>
                                        <span className={`px-2 py-0.5 rounded-md text-[10px] font-semibold shrink-0 ${
                                            isDark ? 'bg-zinc-800 text-lime-300' : 'bg-lime-100 text-lime-700'
                                        }`}>
                                            {item.badge}
                                        </span>
                                    </button>
                                );
                            })}

                            {filteredSdAssets.length > 0 && (
                                <div className={`pt-1.5 mt-1 border-t ${isDark ? 'border-white/[0.07]' : 'border-gray-100'}`}>
                                    <div className={`px-2 py-1 text-[10px] font-semibold uppercase tracking-wide ${isDark ? 'text-zinc-500' : 'text-gray-400'}`}>
                                        SD 2.0 资产库
                                    </div>
                                    <div className="grid grid-cols-4 gap-1.5 p-1">
                                        {filteredSdAssets.map((asset) => (
                                            <button
                                                key={asset.assetId}
                                                type="button"
                                                onMouseDown={(e) => {
                                                    e.preventDefault();
                                                    e.stopPropagation();
                                                }}
                                                onClick={() => applyMentionReplacement(`asset://${asset.assetId}`)}
                                                onTouchEnd={(e) => {
                                                    e.preventDefault();
                                                    e.stopPropagation();
                                                    applyMentionReplacement(`asset://${asset.assetId}`);
                                                }}
                                                className={`relative aspect-square rounded-lg overflow-hidden border transition-all ${
                                                    isDark ? 'bg-zinc-800 border-zinc-700 hover:border-lime-400/70' : 'bg-gray-100 border-gray-200 hover:border-lime-500'
                                                }`}
                                                title={asset.localFileName || asset.assetId}
                                                data-interactive="true"
                                            >
                                                {getSdAssetPreviewUrl(asset) ? (
                                                    <img
                                                        src={getSdAssetPreviewUrl(asset)}
                                                        alt="asset"
                                                        className="w-full h-full object-cover"
                                                        loading="lazy"
                                                    />
                                                ) : (
                                                    <div className="w-full h-full flex items-center justify-center text-zinc-500">
                                                        <Icons.Image size={14} />
                                                    </div>
                                                )}
                                            </button>
                                        ))}
                                    </div>
                                </div>
                            )}
                        </div>
                    ) : (
                        <div className={`px-3 py-3 text-xs ${isDark ? 'text-zinc-500' : 'text-gray-400'}`}>
                            暂无匹配的连线素材
                        </div>
                    )}
                </div>
            )}

            {/* Interactive Hover Preview Portal */}
            {hoverPreview && hoverPopoverPosition && typeof document !== 'undefined' && createPortal(
                <div
                    className="fixed z-[150] pointer-events-auto"
                    style={{
                        left: hoverPopoverPosition.left,
                        top: hoverPopoverPosition.top,
                        transform: hoverPopoverPosition.preferAbove ? 'translateY(-100%)' : 'none',
                    }}
                    onMouseEnter={cancelHideHover}
                    onMouseLeave={scheduleHideHover}
                    onMouseDown={(e) => e.stopPropagation()}
                    onWheel={(e) => e.stopPropagation()}
                    data-interactive="true"
                >
                    <div className={`rounded-2xl overflow-hidden border shadow-2xl backdrop-blur-md ${
                        isDark
                            ? 'bg-[#1D1D20]/95 border-white/[0.12] shadow-[0_18px_48px_rgba(0,0,0,0.75)]'
                            : 'bg-white/95 border-gray-200 shadow-[0_18px_48px_rgba(0,0,0,0.18)]'
                    }`}>
                        {hoverPreview.kind === 'audio' ? (
                            <AudioHoverPlayer
                                url={hoverPreview.url}
                                audioFile={hoverPreview.audioFile}
                                label={hoverPreview.label}
                                badge={hoverPreview.badge}
                                isDark={isDark}
                            />
                        ) : hoverPreview.kind === 'video' ? (
                            <div className="p-2 flex flex-col gap-1.5">
                                <video
                                    src={hoverPreview.url}
                                    controls
                                    muted
                                    playsInline
                                    autoPlay
                                    loop
                                    className="w-[252px] max-h-[190px] rounded-xl bg-black object-contain"
                                />
                                <div className="px-1 flex items-center justify-between gap-2 text-[11px]">
                                    <span className={`font-medium truncate ${isDark ? 'text-zinc-200' : 'text-gray-800'}`}>
                                        {hoverPreview.label}
                                    </span>
                                    <span className={`text-[10px] shrink-0 ${isDark ? 'text-zinc-400' : 'text-gray-500'}`}>
                                        {hoverPreview.badge}
                                    </span>
                                </div>
                            </div>
                        ) : (
                            <div className="p-2 flex flex-col gap-1.5">
                                <img
                                    src={hoverPreview.url}
                                    alt={hoverPreview.label}
                                    className="block max-w-[252px] max-h-[252px] w-auto h-auto rounded-xl object-contain"
                                    draggable={false}
                                />
                                <div className="px-1 flex items-center justify-between gap-2 text-[11px]">
                                    <span className={`font-medium truncate ${isDark ? 'text-zinc-200' : 'text-gray-800'}`}>
                                        {hoverPreview.label}
                                    </span>
                                    <span className={`text-[10px] shrink-0 ${isDark ? 'text-zinc-400' : 'text-gray-500'}`}>
                                        {hoverPreview.badge}
                                    </span>
                                </div>
                            </div>
                        )}
                    </div>
                </div>,
                document.body
            )}

            <PromptExpandModal
                isOpen={isExpanded}
                value={expandedValue}
                placeholder={placeholder}
                title={expandTitle}
                isDark={isDark}
                onChange={handleExpandedChange}
                onClose={closeExpandedEditor}
            />
        </div>
    );
});
RichPromptEditor.displayName = 'RichPromptEditor';
