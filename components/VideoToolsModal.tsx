import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Icons } from './Icons';
import {
    captureVideoFrame,
    extractTimelineThumbnails,
    formatTimecode,
    resolveVideoToSafeBlob,
    trimVideoSegment,
} from '../services/videoEditor';

export interface VideoFrameCaptureResult {
    dataUrl: string;
    width: number;
    height: number;
    timestamp: number;
}

export interface VideoClipExportItem {
    dataUrl: string;
    startTime: number;
    endTime: number;
    duration: number;
    width: number;
    height: number;
    index: number;
    total: number;
}

interface ClipSegment {
    id: string;
    start: number;
    end: number;
}

interface VideoToolsModalProps {
    source: string;
    title: string;
    initialMode: 'clip' | 'frame';
    isDark: boolean;
    onCancel: () => void;
    onConfirmFrame: (result: VideoFrameCaptureResult) => void | Promise<void>;
    onConfirmClips: (items: VideoClipExportItem[]) => void | Promise<void>;
}

const MIN_SEGMENT_DURATION = 0.2;
const FRAME_STEP_SECONDS = 1 / 30;

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);
const roundTime = (value: number) => Math.round(value * 1000) / 1000;

type DragMode =
    | { kind: 'playhead' }
    | { kind: 'start'; segmentId: string }
    | { kind: 'end'; segmentId: string };

export const VideoToolsModal: React.FC<VideoToolsModalProps> = ({
    source,
    title,
    initialMode,
    isDark,
    onCancel,
    onConfirmFrame,
    onConfirmClips,
}) => {
    const videoRef = useRef<HTMLVideoElement>(null);
    const trackRef = useRef<HTMLDivElement>(null);
    const dragModeRef = useRef<DragMode | null>(null);
    const exportAbortRef = useRef<AbortController | null>(null);

    const [mode, setMode] = useState<'clip' | 'frame'>(initialMode);
    const [safeMedia, setSafeMedia] = useState<{ blob: Blob; objectUrl: string } | null>(null);
    const [isLoadingMedia, setIsLoadingMedia] = useState(true);
    const [loadError, setLoadError] = useState<string | null>(null);
    const [duration, setDuration] = useState(0);
    const [videoSize, setVideoSize] = useState({ width: 0, height: 0 });
    const [currentTime, setCurrentTime] = useState(0);
    const [isPlaying, setIsPlaying] = useState(false);
    const [isMuted, setIsMuted] = useState(false);
    const [thumbnails, setThumbnails] = useState<string[]>([]);
    const [segments, setSegments] = useState<ClipSegment[]>([]);
    const [activeSegmentId, setActiveSegmentId] = useState<string>('');
    const [isExporting, setIsExporting] = useState(false);
    const [exportStatus, setExportStatus] = useState<string>('');
    const [actionError, setActionError] = useState<string | null>(null);

    useEffect(() => {
        setMode(initialMode);
    }, [initialMode]);

    useEffect(() => {
        const controller = new AbortController();
        let activeRevoke: (() => void) | undefined;
        let cancelled = false;

        setIsLoadingMedia(true);
        setLoadError(null);
        setActionError(null);
        setSafeMedia(null);
        setDuration(0);
        setVideoSize({ width: 0, height: 0 });
        setCurrentTime(0);
        setIsPlaying(false);
        setThumbnails([]);
        setSegments([]);
        setActiveSegmentId('');

        resolveVideoToSafeBlob(source, controller.signal)
            .then((resolved) => {
                if (cancelled || controller.signal.aborted) {
                    resolved.revoke();
                    return;
                }
                activeRevoke = resolved.revoke;
                setSafeMedia({ blob: resolved.blob, objectUrl: resolved.objectUrl });
            })
            .catch((err) => {
                if (cancelled || controller.signal.aborted) return;
                setIsLoadingMedia(false);
                setLoadError(err instanceof Error ? err.message : '无法加载该视频（链接可能已过期或受跨域限制）。');
            });

        return () => {
            cancelled = true;
            controller.abort();
            activeRevoke?.();
        };
    }, [source]);

    useEffect(() => {
        return () => {
            exportAbortRef.current?.abort();
        };
    }, []);

    useEffect(() => {
        if (!safeMedia?.objectUrl || duration <= 0) return;
        const controller = new AbortController();
        extractTimelineThumbnails(safeMedia.objectUrl, duration, 10, controller.signal).then((thumbs) => {
            if (!controller.signal.aborted && thumbs.length > 0) {
                setThumbnails(thumbs);
            }
        });
        return () => controller.abort();
    }, [safeMedia?.objectUrl, duration]);

    const activeSegment = useMemo(
        () => segments.find((seg) => seg.id === activeSegmentId) || segments[0] || null,
        [segments, activeSegmentId]
    );

    const activeSegmentIndex = useMemo(
        () => (activeSegment ? segments.findIndex((seg) => seg.id === activeSegment.id) : -1),
        [segments, activeSegment]
    );

    const seekTo = useCallback((nextTime: number) => {
        const video = videoRef.current;
        if (!video || !Number.isFinite(duration) || duration <= 0) return;
        const clamped = roundTime(clamp(nextTime, 0, duration));
        video.currentTime = clamped;
        setCurrentTime(clamped);
    }, [duration]);

    const togglePlay = useCallback(() => {
        const video = videoRef.current;
        if (!video || isLoadingMedia || isExporting || !duration) return;
        if (video.paused) {
            if (mode === 'clip' && activeSegment) {
                if (video.currentTime < activeSegment.start || video.currentTime >= activeSegment.end - 0.03) {
                    video.currentTime = activeSegment.start;
                    setCurrentTime(activeSegment.start);
                }
            }
            void video.play().catch(() => {});
        } else {
            video.pause();
        }
    }, [activeSegment, duration, isExporting, isLoadingMedia, mode]);

    const getSegmentBounds = useCallback((segmentId: string) => {
        const idx = segments.findIndex((seg) => seg.id === segmentId);
        const minStart = idx > 0 ? segments[idx - 1].end : 0;
        const maxEnd = idx >= 0 && idx < segments.length - 1 ? segments[idx + 1].start : duration;
        return { minStart, maxEnd };
    }, [duration, segments]);

    const updateSegmentStart = useCallback((segmentId: string, nextStartRaw: number) => {
        setSegments((prev) => {
            const idx = prev.findIndex((s) => s.id === segmentId);
            if (idx === -1) return prev;
            const seg = prev[idx];
            const minStart = idx > 0 ? prev[idx - 1].end : 0;
            const maxStart = Math.max(minStart, seg.end - Math.min(MIN_SEGMENT_DURATION, duration));
            const nextStart = roundTime(clamp(nextStartRaw, minStart, maxStart));
            const next = [...prev];
            next[idx] = { ...seg, start: nextStart };
            return next;
        });
    }, [duration]);

    const updateSegmentEnd = useCallback((segmentId: string, nextEndRaw: number) => {
        setSegments((prev) => {
            const idx = prev.findIndex((s) => s.id === segmentId);
            if (idx === -1) return prev;
            const seg = prev[idx];
            const maxEnd = idx < prev.length - 1 ? prev[idx + 1].start : duration;
            const minEnd = Math.min(maxEnd, seg.start + Math.min(MIN_SEGMENT_DURATION, duration));
            const nextEnd = roundTime(clamp(nextEndRaw, minEnd, maxEnd));
            const next = [...prev];
            next[idx] = { ...seg, end: nextEnd };
            return next;
        });
    }, [duration]);

    const handleSplitAtPlayhead = useCallback(() => {
        if (!duration || isExporting) return;
        const target = segments.find((seg) => currentTime > seg.start + MIN_SEGMENT_DURATION && currentTime < seg.end - MIN_SEGMENT_DURATION);
        if (!target) return;
        const splitTime = roundTime(currentTime);
        const newId = `seg-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
        setSegments((prev) => {
            const idx = prev.findIndex((s) => s.id === target.id);
            if (idx === -1) return prev;
            const first: ClipSegment = { id: target.id, start: target.start, end: splitTime };
            const second: ClipSegment = { id: newId, start: splitTime, end: target.end };
            return [...prev.slice(0, idx), first, second, ...prev.slice(idx + 1)];
        });
        setActiveSegmentId(newId);
    }, [currentTime, duration, isExporting, segments]);

    const handleDeleteSegment = useCallback((segmentId: string) => {
        if (segments.length <= 1 || isExporting) return;
        const idx = segments.findIndex((s) => s.id === segmentId);
        const nextList = segments.filter((s) => s.id !== segmentId);
        setSegments(nextList);
        if (activeSegmentId === segmentId) {
            const fallback = nextList[Math.max(0, idx - 1)] || nextList[0];
            if (fallback) {
                setActiveSegmentId(fallback.id);
                seekTo(fallback.start);
            }
        }
    }, [activeSegmentId, isExporting, seekTo, segments]);

    const handleResetSegments = useCallback(() => {
        if (!duration || isExporting) return;
        const resetSeg = { id: 'seg-1', start: 0, end: roundTime(duration) };
        setSegments([resetSeg]);
        setActiveSegmentId(resetSeg.id);
        seekTo(0);
    }, [duration, isExporting, seekTo]);

    const canSplitAtPlayhead = useMemo(
        () => segments.some((seg) => currentTime > seg.start + MIN_SEGMENT_DURATION && currentTime < seg.end - MIN_SEGMENT_DURATION),
        [currentTime, segments]
    );

    // Loop playback inside active segment while in clip mode
    useEffect(() => {
        if (mode !== 'clip' || !isPlaying || !activeSegment) return;
        let rafId = 0;
        const tick = () => {
            const video = videoRef.current;
            if (!video || video.paused) return;
            setCurrentTime(video.currentTime);
            if (video.currentTime >= activeSegment.end - 0.02) {
                video.currentTime = activeSegment.start;
                setCurrentTime(activeSegment.start);
            }
            rafId = requestAnimationFrame(tick);
        };
        rafId = requestAnimationFrame(tick);
        return () => cancelAnimationFrame(rafId);
    }, [activeSegment, isPlaying, mode]);

    // Keyboard shortcuts inside modal
    useEffect(() => {
        const handleKeyDown = (e: KeyboardEvent) => {
            const target = e.target as HTMLElement | null;
            const isTyping = target?.tagName === 'INPUT' || target?.tagName === 'TEXTAREA' || target?.isContentEditable;

            if (e.key === 'Escape') {
                if (!isExporting) {
                    e.preventDefault();
                    onCancel();
                }
                return;
            }
            if (isTyping || isLoadingMedia || isExporting) return;

            if (e.code === 'Space') {
                e.preventDefault();
                togglePlay();
            } else if (e.key === 'ArrowLeft') {
                e.preventDefault();
                videoRef.current?.pause();
                seekTo(currentTime - (e.shiftKey ? 0.5 : FRAME_STEP_SECONDS));
            } else if (e.key === 'ArrowRight') {
                e.preventDefault();
                videoRef.current?.pause();
                seekTo(currentTime + (e.shiftKey ? 0.5 : FRAME_STEP_SECONDS));
            } else if (mode === 'clip' && activeSegment && (e.key === 'i' || e.key === 'I')) {
                e.preventDefault();
                updateSegmentStart(activeSegment.id, currentTime);
            } else if (mode === 'clip' && activeSegment && (e.key === 'o' || e.key === 'O')) {
                e.preventDefault();
                updateSegmentEnd(activeSegment.id, currentTime);
            }
        };
        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [activeSegment, currentTime, isExporting, isLoadingMedia, mode, onCancel, seekTo, togglePlay, updateSegmentEnd, updateSegmentStart]);

    const pointerToTime = useCallback((clientX: number): number => {
        const track = trackRef.current;
        if (!track || !duration) return 0;
        const rect = track.getBoundingClientRect();
        if (!rect.width) return 0;
        const ratio = clamp((clientX - rect.left) / rect.width, 0, 1);
        return roundTime(ratio * duration);
    }, [duration]);

    const handleTrackPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
        if (isLoadingMedia || isExporting || !duration) return;
        const target = e.target as HTMLElement;
        const handleType = target.dataset.trimHandle;
        const segId = target.dataset.segmentId;
        videoRef.current?.pause();

        if (mode === 'clip' && handleType && segId) {
            e.stopPropagation();
            dragModeRef.current = {
                kind: handleType === 'start' ? 'start' : 'end',
                segmentId: segId,
            };
            setActiveSegmentId(segId);
            trackRef.current?.setPointerCapture(e.pointerId);
            return;
        }

        dragModeRef.current = { kind: 'playhead' };
        const nextTime = pointerToTime(e.clientX);
        seekTo(nextTime);
        if (mode === 'clip') {
            const matched = segments.find((seg) => nextTime >= seg.start && nextTime <= seg.end);
            if (matched) setActiveSegmentId(matched.id);
        }
        e.currentTarget.setPointerCapture(e.pointerId);
    };

    const handleTrackPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
        const drag = dragModeRef.current;
        if (!drag || !duration) return;
        const nextTime = pointerToTime(e.clientX);

        if (drag.kind === 'playhead') {
            seekTo(nextTime);
            return;
        }
        if (drag.kind === 'start') {
            const { minStart } = getSegmentBounds(drag.segmentId);
            const seg = segments.find((s) => s.id === drag.segmentId);
            if (!seg) return;
            const maxStart = Math.max(minStart, seg.end - Math.min(MIN_SEGMENT_DURATION, duration));
            const clamped = roundTime(clamp(nextTime, minStart, maxStart));
            updateSegmentStart(drag.segmentId, clamped);
            seekTo(clamped);
            return;
        }
        if (drag.kind === 'end') {
            const { maxEnd } = getSegmentBounds(drag.segmentId);
            const seg = segments.find((s) => s.id === drag.segmentId);
            if (!seg) return;
            const minEnd = Math.min(maxEnd, seg.start + Math.min(MIN_SEGMENT_DURATION, duration));
            const clamped = roundTime(clamp(nextTime, minEnd, maxEnd));
            updateSegmentEnd(drag.segmentId, clamped);
            seekTo(clamped);
        }
    };

    const handleTrackPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
        dragModeRef.current = null;
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
            e.currentTarget.releasePointerCapture(e.pointerId);
        }
    };

    const handleConfirmFrameCapture = async () => {
        const video = videoRef.current;
        if (!video || isLoadingMedia || isExporting) return;
        video.pause();
        setActionError(null);
        setIsExporting(true);
        setExportStatus('正在截取当前帧...');
        try {
            const captured = captureVideoFrame(video);
            await onConfirmFrame({
                dataUrl: captured.dataUrl,
                width: captured.width,
                height: captured.height,
                timestamp: roundTime(video.currentTime),
            });
        } catch (err) {
            setActionError(err instanceof Error ? err.message : '截帧失败，请重试。');
            setIsExporting(false);
            setExportStatus('');
        }
    };

    const handleExportSegments = async (targetSegments: ClipSegment[]) => {
        if (!safeMedia?.blob || targetSegments.length === 0 || isExporting) return;
        videoRef.current?.pause();
        setActionError(null);
        setIsExporting(true);

        const controller = new AbortController();
        exportAbortRef.current = controller;

        try {
            const results: VideoClipExportItem[] = [];
            for (let i = 0; i < targetSegments.length; i++) {
                const seg = targetSegments[i];
                const prefix = targetSegments.length > 1 ? `正在剪辑片段 ${i + 1}/${targetSegments.length}` : '正在剪辑视频';
                setExportStatus(`${prefix} (0%)...`);
                const trimmed = await trimVideoSegment({
                    blob: safeMedia.blob,
                    startTime: seg.start,
                    endTime: seg.end,
                    signal: controller.signal,
                    onProgress: (pct) => setExportStatus(`${prefix} (${pct}%)...`),
                });
                results.push({
                    dataUrl: trimmed.dataUrl,
                    startTime: seg.start,
                    endTime: seg.end,
                    duration: trimmed.duration,
                    width: videoSize.width || 1280,
                    height: videoSize.height || 720,
                    index: i,
                    total: targetSegments.length,
                });
            }
            setExportStatus('正在生成新视频节点...');
            await onConfirmClips(results);
        } catch (err: any) {
            if (err?.name !== 'AbortError') {
                setActionError(err instanceof Error ? err.message : '视频剪辑失败，请重试。');
            }
            setIsExporting(false);
            setExportStatus('');
        } finally {
            exportAbortRef.current = null;
        }
    };

    const playheadPct = duration > 0 ? clamp((currentTime / duration) * 100, 0, 100) : 0;
    const shellBg = isDark ? 'border-zinc-700 bg-[#151619] text-zinc-100' : 'border-gray-200 bg-white text-gray-900';
    const subText = isDark ? 'text-zinc-400' : 'text-gray-500';
    const panelBg = isDark ? 'bg-[#1D1F24] border-zinc-800' : 'bg-gray-50 border-gray-200';
    const btnSurface = isDark
        ? 'border-zinc-700 bg-zinc-800/80 text-zinc-200 hover:bg-zinc-700'
        : 'border-gray-200 bg-white text-gray-700 hover:bg-gray-100';

    return (
        <div
            className="fixed inset-0 z-[220] flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
            onMouseDown={(event) => {
                if (event.target === event.currentTarget && !isExporting) onCancel();
            }}
        >
            <div
                className={`w-full max-w-[980px] rounded-2xl border p-4 shadow-2xl ${shellBg}`}
                data-interactive="true"
                onMouseDown={(e) => e.stopPropagation()}
            >
                {/* Header */}
                <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                        <div className="min-w-0">
                            <h2 className="text-sm font-semibold truncate">
                                {mode === 'clip' ? '视频剪辑分段' : '视频截帧'} · {title}
                            </h2>
                            <p className={`mt-0.5 text-[11px] ${subText}`}>
                                {mode === 'clip'
                                    ? '拖动区间起止滑块或点击分段拆分片段，输出为新的视频节点'
                                    : '拖动时间轴或逐帧微调定位画面，截取当前帧输出为图片节点'}
                            </p>
                        </div>
                    </div>

                    <div className="flex items-center gap-2">
                        <div className={`flex items-center rounded-lg border p-0.5 ${isDark ? 'border-zinc-700 bg-zinc-900' : 'border-gray-200 bg-gray-100'}`}>
                            <button
                                type="button"
                                disabled={isExporting}
                                onClick={() => setMode('clip')}
                                className={`flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-semibold transition-colors ${
                                    mode === 'clip'
                                        ? 'bg-lime-500 text-zinc-950 shadow-sm'
                                        : (isDark ? 'text-zinc-400 hover:text-zinc-100' : 'text-gray-600 hover:text-gray-900')
                                }`}
                            >
                                <Icons.Scissors size={12} />
                                <span>剪辑分段</span>
                            </button>
                            <button
                                type="button"
                                disabled={isExporting}
                                onClick={() => setMode('frame')}
                                className={`flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-semibold transition-colors ${
                                    mode === 'frame'
                                        ? 'bg-lime-500 text-zinc-950 shadow-sm'
                                        : (isDark ? 'text-zinc-400 hover:text-zinc-100' : 'text-gray-600 hover:text-gray-900')
                                }`}
                            >
                                <Icons.Aperture size={12} />
                                <span>截帧</span>
                            </button>
                        </div>

                        <button
                            type="button"
                            disabled={isExporting}
                            onClick={onCancel}
                            className={`rounded-lg p-2 ${
                                isDark ? 'text-zinc-400 hover:bg-zinc-800 hover:text-white' : 'text-gray-500 hover:bg-gray-100 hover:text-gray-900'
                            } disabled:opacity-40`}
                        >
                            <Icons.X size={18} />
                        </button>
                    </div>
                </div>

                {/* Video Stage */}
                <div className="relative flex h-[38vh] min-h-[240px] max-h-[440px] w-full items-center justify-center overflow-hidden rounded-xl bg-black border border-white/10">
                    {safeMedia?.objectUrl && !loadError && (
                        <video
                            ref={videoRef}
                            src={safeMedia.objectUrl}
                            muted={isMuted}
                            playsInline
                            preload="auto"
                            className="max-h-full max-w-full object-contain cursor-pointer"
                            onClick={togglePlay}
                            onLoadedMetadata={(e) => {
                                const v = e.currentTarget;
                                const dur = Number.isFinite(v.duration) && v.duration > 0 ? roundTime(v.duration) : 0;
                                setDuration(dur);
                                setVideoSize({ width: v.videoWidth || 0, height: v.videoHeight || 0 });
                                setIsLoadingMedia(false);
                                if (dur > 0) {
                                    const initSeg = { id: 'seg-1', start: 0, end: dur };
                                    setSegments([initSeg]);
                                    setActiveSegmentId(initSeg.id);
                                }
                            }}
                            onTimeUpdate={(e) => {
                                if (!dragModeRef.current) {
                                    setCurrentTime(e.currentTarget.currentTime);
                                }
                            }}
                            onPlay={() => setIsPlaying(true)}
                            onPause={() => setIsPlaying(false)}
                            onEnded={() => setIsPlaying(false)}
                            onError={() => {
                                setIsLoadingMedia(false);
                                setLoadError('浏览器无法解码此视频文件。');
                            }}
                        />
                    )}

                    {isLoadingMedia && !loadError && (
                        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/60 text-zinc-300">
                            <Icons.Loader2 size={24} className="animate-spin text-lime-400" />
                            <span className="text-xs">正在加载视频资源...</span>
                        </div>
                    )}

                    {loadError && (
                        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 px-6 text-center text-red-400">
                            <Icons.AlertTriangle size={24} />
                            <span className="text-xs">{loadError}</span>
                        </div>
                    )}

                    {videoSize.width > 0 && videoSize.height > 0 && !loadError && (
                        <div className="pointer-events-none absolute top-2.5 left-2.5 rounded-md bg-black/65 px-2 py-0.5 font-mono text-[10px] text-zinc-200 border border-white/10">
                            {videoSize.width}×{videoSize.height}
                        </div>
                    )}
                </div>

                {/* Transport Bar */}
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                        <button
                            type="button"
                            disabled={isLoadingMedia || !!loadError || isExporting}
                            onClick={togglePlay}
                            className={`flex h-8 w-8 items-center justify-center rounded-lg border transition-colors ${btnSurface} disabled:opacity-40`}
                            title="播放 / 暂停 (Space)"
                        >
                            {isPlaying ? <Icons.Pause size={14} /> : <Icons.Play size={14} className="ml-0.5" />}
                        </button>
                        <button
                            type="button"
                            disabled={isLoadingMedia || !!loadError || isExporting}
                            onClick={() => {
                                videoRef.current?.pause();
                                seekTo(currentTime - FRAME_STEP_SECONDS);
                            }}
                            className={`flex h-8 items-center gap-1 rounded-lg border px-2 text-[11px] font-medium ${btnSurface} disabled:opacity-40`}
                            title="上一帧 (←)"
                        >
                            <Icons.ChevronLeft size={13} />
                            <span>-1帧</span>
                        </button>
                        <button
                            type="button"
                            disabled={isLoadingMedia || !!loadError || isExporting}
                            onClick={() => {
                                videoRef.current?.pause();
                                seekTo(currentTime + FRAME_STEP_SECONDS);
                            }}
                            className={`flex h-8 items-center gap-1 rounded-lg border px-2 text-[11px] font-medium ${btnSurface} disabled:opacity-40`}
                            title="下一帧 (→)"
                        >
                            <span>+1帧</span>
                            <Icons.ChevronRight size={13} />
                        </button>

                        <div className={`ml-1.5 rounded-lg border px-2.5 py-1 font-mono text-xs tabular-nums ${panelBg}`}>
                            <span className="text-lime-400 font-semibold">{formatTimecode(currentTime)}</span>
                            <span className={`mx-1 ${subText}`}>/</span>
                            <span>{formatTimecode(duration)}</span>
                        </div>
                    </div>

                    <div className="flex items-center gap-1.5">
                        {mode === 'frame' ? (
                            <>
                                <button
                                    type="button"
                                    disabled={isLoadingMedia || !!loadError || isExporting}
                                    onClick={() => { videoRef.current?.pause(); seekTo(0); }}
                                    className={`flex h-8 items-center gap-1 rounded-lg border px-2.5 text-[11px] font-medium ${btnSurface} disabled:opacity-40`}
                                >
                                    <Icons.SkipBack size={12} />
                                    <span>首帧</span>
                                </button>
                                <button
                                    type="button"
                                    disabled={isLoadingMedia || !!loadError || isExporting}
                                    onClick={() => {
                                        videoRef.current?.pause();
                                        seekTo(Math.max(0, duration - 0.04));
                                    }}
                                    className={`flex h-8 items-center gap-1 rounded-lg border px-2.5 text-[11px] font-medium ${btnSurface} disabled:opacity-40`}
                                >
                                    <span>尾帧</span>
                                    <Icons.SkipForward size={12} />
                                </button>
                            </>
                        ) : (
                            <>
                                <button
                                    type="button"
                                    disabled={!activeSegment || isLoadingMedia || !!loadError || isExporting}
                                    onClick={() => activeSegment && updateSegmentStart(activeSegment.id, currentTime)}
                                    className={`h-8 rounded-lg border px-2.5 text-[11px] font-medium ${btnSurface} disabled:opacity-40`}
                                    title="将当前播放头设为所选片段起点 (I)"
                                >
                                    设为起点 (I)
                                </button>
                                <button
                                    type="button"
                                    disabled={!activeSegment || isLoadingMedia || !!loadError || isExporting}
                                    onClick={() => activeSegment && updateSegmentEnd(activeSegment.id, currentTime)}
                                    className={`h-8 rounded-lg border px-2.5 text-[11px] font-medium ${btnSurface} disabled:opacity-40`}
                                    title="将当前播放头设为所选片段终点 (O)"
                                >
                                    设为终点 (O)
                                </button>
                                <button
                                    type="button"
                                    disabled={!canSplitAtPlayhead || isLoadingMedia || !!loadError || isExporting}
                                    onClick={handleSplitAtPlayhead}
                                    className={`flex h-8 items-center gap-1 rounded-lg border px-2.5 text-[11px] font-medium ${btnSurface} disabled:opacity-40`}
                                    title="在当前播放位置拆分为两个片段"
                                >
                                    <Icons.SplitSquareHorizontal size={13} />
                                    <span>分段</span>
                                </button>
                                <button
                                    type="button"
                                    disabled={isLoadingMedia || !!loadError || isExporting}
                                    onClick={handleResetSegments}
                                    className={`flex h-8 items-center gap-1 rounded-lg border px-2 text-[11px] font-medium ${btnSurface} disabled:opacity-40`}
                                    title="重置分段"
                                >
                                    <Icons.RotateCcw size={12} />
                                </button>
                            </>
                        )}

                        <button
                            type="button"
                            onClick={() => setIsMuted((prev) => !prev)}
                            className={`flex h-8 w-8 items-center justify-center rounded-lg border ${btnSurface}`}
                            title={isMuted ? '取消静音' : '静音'}
                        >
                            {isMuted ? <Icons.VolumeX size={14} /> : <Icons.Volume2 size={14} />}
                        </button>
                    </div>
                </div>

                {/* Filmstrip Timeline */}
                <div
                    ref={trackRef}
                    onPointerDown={handleTrackPointerDown}
                    onPointerMove={handleTrackPointerMove}
                    onPointerUp={handleTrackPointerUp}
                    onPointerCancel={handleTrackPointerUp}
                    className={`relative mt-3 h-16 w-full select-none overflow-hidden rounded-xl border ${
                        isDark ? 'border-zinc-700 bg-zinc-900' : 'border-gray-300 bg-gray-200'
                    } ${isLoadingMedia || !!loadError ? 'opacity-50 pointer-events-none' : 'cursor-pointer'}`}
                >
                    {/* Thumbnail Strip */}
                    <div className="absolute inset-0 flex">
                        {thumbnails.length > 0 ? (
                            thumbnails.map((thumb, idx) => (
                                <img
                                    key={idx}
                                    src={thumb}
                                    alt=""
                                    draggable={false}
                                    className="h-full flex-1 object-cover pointer-events-none select-none"
                                />
                            ))
                        ) : (
                            <div className="h-full w-full flex items-center justify-center text-[11px] text-zinc-500">
                                {isLoadingMedia ? '加载时间轴...' : '点击或拖动以定位'}
                            </div>
                        )}
                    </div>

                    {/* Segments Overlay in Clip Mode */}
                    {mode === 'clip' && duration > 0 && segments.map((seg, idx) => {
                        const leftPct = clamp((seg.start / duration) * 100, 0, 100);
                        const widthPct = clamp(((seg.end - seg.start) / duration) * 100, 0.5, 100 - leftPct);
                        const isActive = seg.id === activeSegment?.id;
                        return (
                            <div
                                key={seg.id}
                                className={`absolute top-0 bottom-0 transition-colors ${
                                    isActive
                                        ? 'border-2 border-lime-400 bg-lime-400/15 z-10'
                                        : 'border border-sky-400/70 bg-sky-400/10 z-[5]'
                                }`}
                                style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                            >
                                <span
                                    onPointerDown={(e) => {
                                        e.stopPropagation();
                                        setActiveSegmentId(seg.id);
                                        seekTo(seg.start);
                                    }}
                                    className={`absolute top-1 left-2 rounded px-1.5 py-0.5 text-[10px] font-bold shadow ${
                                        isActive ? 'bg-lime-400 text-zinc-950' : 'bg-black/70 text-white'
                                    }`}
                                >
                                    片段 {idx + 1}
                                </span>

                                {isActive && (
                                    <>
                                        <div
                                            data-trim-handle="start"
                                            data-segment-id={seg.id}
                                            className="absolute top-0 bottom-0 -left-1.5 w-3 cursor-ew-resize flex items-center justify-center z-20"
                                            title="拖动调整起点"
                                        >
                                            <div className="h-9 w-1.5 rounded-full bg-lime-400 shadow pointer-events-none" />
                                        </div>
                                        <div
                                            data-trim-handle="end"
                                            data-segment-id={seg.id}
                                            className="absolute top-0 bottom-0 -right-1.5 w-3 cursor-ew-resize flex items-center justify-center z-20"
                                            title="拖动调整终点"
                                        >
                                            <div className="h-9 w-1.5 rounded-full bg-lime-400 shadow pointer-events-none" />
                                        </div>
                                    </>
                                )}
                            </div>
                        );
                    })}

                    {/* Playhead */}
                    <div
                        className="pointer-events-none absolute top-0 bottom-0 z-30 w-0.5 bg-white shadow-[0_0_8px_rgba(255,255,255,0.9)]"
                        style={{ left: `${playheadPct}%` }}
                    >
                        <div className="absolute -top-0.5 -left-1.5 h-3 w-3.5 rounded-b-sm bg-white border border-zinc-900" />
                    </div>
                </div>

                {/* Segment Chips & Fine Inputs in Clip Mode */}
                {mode === 'clip' && duration > 0 && (
                    <div className={`mt-3 rounded-xl border p-2.5 ${panelBg}`}>
                        <div className="flex flex-wrap items-center gap-1.5">
                            {segments.map((seg, idx) => {
                                const isActive = seg.id === activeSegment?.id;
                                const segDur = Math.max(0, seg.end - seg.start);
                                return (
                                    <div
                                        key={seg.id}
                                        onClick={() => {
                                            setActiveSegmentId(seg.id);
                                            seekTo(seg.start);
                                        }}
                                        className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-medium cursor-pointer transition-colors ${
                                            isActive
                                                ? 'border-lime-500 bg-lime-500/15 text-lime-400'
                                                : (isDark ? 'border-zinc-700 bg-zinc-900/70 text-zinc-300 hover:border-zinc-500' : 'border-gray-200 bg-white text-gray-700 hover:border-gray-400')
                                        }`}
                                    >
                                        <span className="font-semibold">片段 {idx + 1}</span>
                                        <span className="font-mono text-[10px] opacity-85">
                                            {seg.start.toFixed(2)}s - {seg.end.toFixed(2)}s ({segDur.toFixed(2)}s)
                                        </span>
                                        {segments.length > 1 && (
                                            <button
                                                type="button"
                                                disabled={isExporting}
                                                onClick={(e) => {
                                                    e.stopPropagation();
                                                    handleDeleteSegment(seg.id);
                                                }}
                                                className="ml-0.5 rounded p-0.5 hover:bg-red-500/20 hover:text-red-400"
                                                title="删除片段"
                                            >
                                                <Icons.X size={11} />
                                            </button>
                                        )}
                                    </div>
                                );
                            })}
                        </div>

                        {activeSegment && (
                            <div className="mt-2.5 flex flex-wrap items-center gap-3 text-[11px]">
                                <div className="flex items-center gap-1.5">
                                    <span className={subText}>当前编辑: 片段 {activeSegmentIndex + 1}</span>
                                </div>
                                <label className="flex items-center gap-1.5">
                                    <span className={subText}>起点(s)</span>
                                    <input
                                        type="number"
                                        step={0.05}
                                        min={0}
                                        max={duration}
                                        disabled={isExporting}
                                        value={Number(activeSegment.start.toFixed(2))}
                                        onChange={(e) => {
                                            const val = parseFloat(e.target.value);
                                            if (Number.isFinite(val)) {
                                                updateSegmentStart(activeSegment.id, val);
                                            }
                                        }}
                                        className={`w-20 rounded-md border px-2 py-1 font-mono text-xs outline-none ${
                                            isDark ? 'border-zinc-700 bg-zinc-900 text-zinc-100' : 'border-gray-300 bg-white text-gray-900'
                                        }`}
                                    />
                                </label>
                                <label className="flex items-center gap-1.5">
                                    <span className={subText}>终点(s)</span>
                                    <input
                                        type="number"
                                        step={0.05}
                                        min={0}
                                        max={duration}
                                        disabled={isExporting}
                                        value={Number(activeSegment.end.toFixed(2))}
                                        onChange={(e) => {
                                            const val = parseFloat(e.target.value);
                                            if (Number.isFinite(val)) {
                                                updateSegmentEnd(activeSegment.id, val);
                                            }
                                        }}
                                        className={`w-20 rounded-md border px-2 py-1 font-mono text-xs outline-none ${
                                            isDark ? 'border-zinc-700 bg-zinc-900 text-zinc-100' : 'border-gray-300 bg-white text-gray-900'
                                        }`}
                                    />
                                </label>
                                <span className={`font-mono ${subText}`}>
                                    输出时长: {(activeSegment.end - activeSegment.start).toFixed(2)}s
                                </span>
                            </div>
                        )}
                    </div>
                )}

                {actionError && (
                    <div className="mt-3 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-400">
                        {actionError}
                    </div>
                )}

                {/* Footer */}
                <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
                    <div className={`text-[11px] ${subText}`}>
                        {isExporting ? (
                            <span className="flex items-center gap-1.5 text-lime-400 font-medium">
                                <Icons.Loader2 size={13} className="animate-spin" />
                                <span>{exportStatus}</span>
                            </span>
                        ) : (
                            <span>快捷键: Space 播放/暂停 · ←/→ 逐帧{mode === 'clip' ? ' · I/O 设起终点' : ''}</span>
                        )}
                    </div>

                    <div className="flex items-center gap-2">
                        <button
                            type="button"
                            disabled={isExporting}
                            onClick={onCancel}
                            className={`rounded-lg border px-3.5 py-2 text-xs font-medium ${btnSurface} disabled:opacity-40`}
                        >
                            取消
                        </button>

                        {mode === 'frame' ? (
                            <button
                                type="button"
                                disabled={isLoadingMedia || !!loadError || isExporting}
                                onClick={handleConfirmFrameCapture}
                                className="flex items-center gap-1.5 rounded-lg bg-lime-500 px-4 py-2 text-xs font-semibold text-zinc-950 hover:bg-lime-400 disabled:opacity-40"
                            >
                                <Icons.Aperture size={14} />
                                <span>截取当前帧并输出图片节点</span>
                            </button>
                        ) : segments.length > 1 ? (
                            <>
                                <button
                                    type="button"
                                    disabled={!activeSegment || isLoadingMedia || !!loadError || isExporting}
                                    onClick={() => activeSegment && handleExportSegments([activeSegment])}
                                    className={`rounded-lg border px-3.5 py-2 text-xs font-semibold ${btnSurface} disabled:opacity-40`}
                                >
                                    仅输出当前片段
                                </button>
                                <button
                                    type="button"
                                    disabled={isLoadingMedia || !!loadError || isExporting}
                                    onClick={() => handleExportSegments(segments)}
                                    className="flex items-center gap-1.5 rounded-lg bg-lime-500 px-4 py-2 text-xs font-semibold text-zinc-950 hover:bg-lime-400 disabled:opacity-40"
                                >
                                    <Icons.Scissors size={14} />
                                    <span>输出全部 {segments.length} 个视频节点</span>
                                </button>
                            </>
                        ) : (
                            <button
                                type="button"
                                disabled={!activeSegment || isLoadingMedia || !!loadError || isExporting}
                                onClick={() => activeSegment && handleExportSegments([activeSegment])}
                                className="flex items-center gap-1.5 rounded-lg bg-lime-500 px-4 py-2 text-xs font-semibold text-zinc-950 hover:bg-lime-400 disabled:opacity-40"
                            >
                                <Icons.Scissors size={14} />
                                <span>输出剪辑视频节点</span>
                            </button>
                        )}
                    </div>
                </div>
            </div>
        </div>
    );
};
