import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Icons } from './Icons';

interface CropRect {
    x: number;
    y: number;
    width: number;
    height: number;
}

export interface ImageCropResult {
    dataUrl: string;
    width: number;
    height: number;
}

interface ImageCropModalProps {
    source: string;
    fallbackSource?: string;
    isDark: boolean;
    onCancel: () => void;
    onConfirm: (result: ImageCropResult) => void | Promise<void>;
}

type Interaction = {
    mode: 'draw' | 'move' | 'resize';
    startX: number;
    startY: number;
    initial: CropRect;
    handle?: 'nw' | 'ne' | 'sw' | 'se';
};

const MIN_CROP_SIZE = 24;

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);

const normalizeRect = (startX: number, startY: number, endX: number, endY: number): CropRect => ({
    x: Math.min(startX, endX),
    y: Math.min(startY, endY),
    width: Math.abs(endX - startX),
    height: Math.abs(endY - startY),
});

const fetchAsBlobUrl = async (url: string, init: RequestInit): Promise<{ src: string; revoke: () => void }> => {
    const res = await fetch(url, init);
    if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
    }
    const blob = await res.blob();
    const mime = (blob.type || '').toLowerCase();
    if (!blob.size || mime.includes('text/html') || mime.includes('application/json')) {
        throw new Error('Response was not a valid image.');
    }
    const objectUrl = URL.createObjectURL(blob);
    return {
        src: objectUrl,
        revoke: () => URL.revokeObjectURL(objectUrl),
    };
};

const resolveCandidateToSafeSrc = async (
    candidate: string,
    signal: AbortSignal,
): Promise<{ src: string; revoke?: () => void }> => {
    const trimmed = String(candidate || '').trim();
    if (!trimmed) throw new Error('Empty image source.');

    if (!/^https?:\/\//i.test(trimmed)) {
        return { src: trimmed };
    }

    // 1. Direct CORS fetch avoids Chrome's non-CORS <img> cache taint conflicts when upstream allows CORS
    try {
        return await fetchAsBlobUrl(trimmed, {
            mode: 'cors',
            credentials: 'omit',
            signal,
        });
    } catch (directError) {
        if (signal.aborted) throw directError;
    }

    // 2. Same-origin dev/preview proxy fallback when upstream blocks CORS
    return await fetchAsBlobUrl(`/__image_proxy?url=${encodeURIComponent(trimmed)}`, {
        signal,
    });
};

export const ImageCropModal: React.FC<ImageCropModalProps> = ({
    source,
    fallbackSource,
    isDark,
    onCancel,
    onConfirm,
}) => {
    const stageRef = useRef<HTMLDivElement>(null);
    const imageRef = useRef<HTMLImageElement>(null);
    const interactionRef = useRef<Interaction | null>(null);
    const displaySizeRef = useRef({ width: 0, height: 0 });
    const [resolvedSrc, setResolvedSrc] = useState<string | null>(null);
    const [isLoadingImage, setIsLoadingImage] = useState(true);
    const [naturalSize, setNaturalSize] = useState({ width: 0, height: 0 });
    const [displaySize, setDisplaySize] = useState({ width: 0, height: 0 });
    const [crop, setCrop] = useState<CropRect | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [isConfirming, setIsConfirming] = useState(false);

    useEffect(() => {
        const controller = new AbortController();
        let activeRevoke: (() => void) | undefined;
        let cancelled = false;

        displaySizeRef.current = { width: 0, height: 0 };
        setNaturalSize({ width: 0, height: 0 });
        setDisplaySize({ width: 0, height: 0 });
        setCrop(null);
        setError(null);
        setResolvedSrc(null);
        setIsLoadingImage(true);

        const candidates = [
            source,
            ...(fallbackSource && fallbackSource !== source ? [fallbackSource] : []),
        ].filter(Boolean);

        const loadSafeImage = async () => {
            for (const candidate of candidates) {
                if (cancelled || controller.signal.aborted) return;
                try {
                    const resolved = await resolveCandidateToSafeSrc(candidate, controller.signal);
                    if (cancelled || controller.signal.aborted) {
                        resolved.revoke?.();
                        return;
                    }
                    activeRevoke = resolved.revoke;
                    setResolvedSrc(resolved.src);
                    return;
                } catch {
                    // Try next candidate
                }
            }

            if (!cancelled && !controller.signal.aborted) {
                setIsLoadingImage(false);
                setError('无法加载该图片进行剪裁（原图链接可能已过期或跨域受限）。');
            }
        };

        loadSafeImage();

        return () => {
            cancelled = true;
            controller.abort();
            activeRevoke?.();
        };
    }, [source, fallbackSource]);

    useEffect(() => {
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape' && !isConfirming) {
                onCancel();
            }
        };
        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [isConfirming, onCancel]);

    const updateDisplaySize = useCallback((width: number, height: number) => {
        if (!width || !height) return;
        const maxWidth = Math.min(window.innerWidth * 0.82, 1100);
        const maxHeight = Math.min(window.innerHeight * 0.68, 760);
        const scale = Math.min(1, maxWidth / width, maxHeight / height);
        const next = {
            width: Math.max(1, Math.round(width * scale)),
            height: Math.max(1, Math.round(height * scale)),
        };
        const previous = displaySizeRef.current;
        displaySizeRef.current = next;
        setDisplaySize(next);
        setCrop((current) => current ? {
            x: previous.width ? clamp(current.x * next.width / previous.width, 0, next.width) : current.x,
            y: previous.height ? clamp(current.y * next.height / previous.height, 0, next.height) : current.y,
            width: previous.width ? clamp(current.width * next.width / previous.width, MIN_CROP_SIZE, next.width) : current.width,
            height: previous.height ? clamp(current.height * next.height / previous.height, MIN_CROP_SIZE, next.height) : current.height,
        } : { x: 0, y: 0, width: next.width, height: next.height });
    }, []);

    useEffect(() => {
        const handleResize = () => updateDisplaySize(naturalSize.width, naturalSize.height);
        window.addEventListener('resize', handleResize);
        return () => window.removeEventListener('resize', handleResize);
    }, [naturalSize.height, naturalSize.width, updateDisplaySize]);

    const getLocalPoint = (clientX: number, clientY: number) => {
        const stage = stageRef.current;
        if (!stage) return null;
        const bounds = stage.getBoundingClientRect();
        return {
            x: clamp(clientX - bounds.left, 0, displaySize.width),
            y: clamp(clientY - bounds.top, 0, displaySize.height),
        };
    };

    const handleStagePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
        if (isConfirming || !displaySize.width || !displaySize.height) return;
        if ((event.target as HTMLElement).closest('[data-crop-control="true"]')) return;
        const point = getLocalPoint(event.clientX, event.clientY);
        if (!point) return;
        interactionRef.current = {
            mode: 'draw',
            startX: point.x,
            startY: point.y,
            initial: { x: point.x, y: point.y, width: 0, height: 0 },
        };
        setCrop({ x: point.x, y: point.y, width: 0, height: 0 });
        event.currentTarget.setPointerCapture(event.pointerId);
    };

    const handleCropPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
        if (isConfirming || !crop) return;
        event.stopPropagation();
        const point = getLocalPoint(event.clientX, event.clientY);
        if (!point) return;
        const handle = (event.target as HTMLElement).dataset.cropHandle as Interaction['handle'] | undefined;
        interactionRef.current = {
            mode: handle ? 'resize' : 'move',
            startX: point.x,
            startY: point.y,
            initial: crop,
            handle,
        };
        stageRef.current?.setPointerCapture(event.pointerId);
    };

    const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
        const interaction = interactionRef.current;
        if (!interaction) return;
        const point = getLocalPoint(event.clientX, event.clientY);
        if (!point) return;
        const dx = point.x - interaction.startX;
        const dy = point.y - interaction.startY;

        if (interaction.mode === 'draw') {
            setCrop(normalizeRect(interaction.startX, interaction.startY, point.x, point.y));
            return;
        }

        if (interaction.mode === 'move') {
            setCrop({
                ...interaction.initial,
                x: clamp(interaction.initial.x + dx, 0, displaySize.width - interaction.initial.width),
                y: clamp(interaction.initial.y + dy, 0, displaySize.height - interaction.initial.height),
            });
            return;
        }

        const initial = interaction.initial;
        let left = initial.x;
        let top = initial.y;
        let right = initial.x + initial.width;
        let bottom = initial.y + initial.height;

        if (interaction.handle?.includes('w')) left = clamp(initial.x + dx, 0, right - MIN_CROP_SIZE);
        if (interaction.handle?.includes('e')) right = clamp(initial.x + initial.width + dx, left + MIN_CROP_SIZE, displaySize.width);
        if (interaction.handle?.includes('n')) top = clamp(initial.y + dy, 0, bottom - MIN_CROP_SIZE);
        if (interaction.handle?.includes('s')) bottom = clamp(initial.y + initial.height + dy, top + MIN_CROP_SIZE, displaySize.height);

        setCrop({ x: left, y: top, width: right - left, height: bottom - top });
    };

    const handlePointerUp = (event: React.PointerEvent<HTMLDivElement>) => {
        interactionRef.current = null;
        if (event.currentTarget.hasPointerCapture(event.pointerId)) {
            event.currentTarget.releasePointerCapture(event.pointerId);
        }
    };

    const handleConfirm = async () => {
        if (!crop || !naturalSize.width || !naturalSize.height || !displaySize.width || !displaySize.height) return;
        if (crop.width < 2 || crop.height < 2) {
            setError('Please select a larger crop area.');
            return;
        }

        const image = imageRef.current;
        if (!image) return;
        setError(null);
        setIsConfirming(true);

        try {
            const sourceX = Math.max(0, Math.floor(crop.x / displaySize.width * naturalSize.width));
            const sourceY = Math.max(0, Math.floor(crop.y / displaySize.height * naturalSize.height));
            const sourceWidth = Math.max(1, Math.min(naturalSize.width - sourceX, Math.floor(crop.width / displaySize.width * naturalSize.width)));
            const sourceHeight = Math.max(1, Math.min(naturalSize.height - sourceY, Math.floor(crop.height / displaySize.height * naturalSize.height)));
            const canvas = document.createElement('canvas');
            canvas.width = sourceWidth;
            canvas.height = sourceHeight;
            const context = canvas.getContext('2d');
            if (!context) throw new Error('Unable to create an image canvas.');
            context.imageSmoothingEnabled = true;
            context.imageSmoothingQuality = 'high';
            context.drawImage(image, sourceX, sourceY, sourceWidth, sourceHeight, 0, 0, sourceWidth, sourceHeight);
            const dataUrl = canvas.toDataURL('image/png');
            await onConfirm({ dataUrl, width: sourceWidth, height: sourceHeight });
        } catch (cause) {
            const message = cause instanceof Error ? cause.message : 'Unable to crop this image.';
            setError(message.includes('tainted') || message.includes('SecurityError')
                ? 'This image cannot be cropped because its source does not allow canvas access.'
                : message);
            setIsConfirming(false);
        }
    };

    const stageStyle: React.CSSProperties = displaySize.width && displaySize.height
        ? { width: displaySize.width, height: displaySize.height }
        : { visibility: 'hidden' };
    const frameStyle = crop ? { left: crop.x, top: crop.y, width: crop.width, height: crop.height } : undefined;

    return (
        <div
            className="fixed inset-0 z-[220] flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
            onMouseDown={(event) => {
                if (event.target === event.currentTarget && !isConfirming) onCancel();
            }}
        >
            <div
                className={`w-full max-w-[1180px] rounded-2xl border p-4 shadow-2xl ${
                    isDark ? 'border-zinc-700 bg-[#151619] text-zinc-100' : 'border-gray-200 bg-white text-gray-900'
                }`}
                data-interactive="true"
            >
                <div className="mb-3 flex items-center justify-between">
                    <div>
                        <h2 className="text-sm font-semibold">Crop Image</h2>
                        <p className={`mt-1 text-[11px] ${isDark ? 'text-zinc-500' : 'text-gray-500'}`}>
                            Drag the frame to move it, or drag a corner to resize it.
                        </p>
                    </div>
                    <button
                        className={`rounded-lg p-2 ${
                            isDark ? 'text-zinc-400 hover:bg-zinc-800 hover:text-white' : 'text-gray-500 hover:bg-gray-100 hover:text-gray-900'
                        }`}
                        onClick={onCancel}
                        disabled={isConfirming}
                        data-interactive="true"
                    >
                        <Icons.X size={18} />
                    </button>
                </div>

                <div className="relative flex min-h-[260px] items-center justify-center overflow-auto rounded-xl bg-black/30 p-3">
                    {isLoadingImage && !error && (
                        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-2 text-xs text-zinc-400">
                            <Icons.Loader2 size={20} className="animate-spin text-lime-400" />
                            <span>正在加载图片...</span>
                        </div>
                    )}

                    <div
                        ref={stageRef}
                        className="relative select-none touch-none"
                        style={stageStyle}
                        onPointerDown={handleStagePointerDown}
                        onPointerMove={handlePointerMove}
                        onPointerUp={handlePointerUp}
                        onPointerCancel={handlePointerUp}
                        data-interactive="true"
                    >
                        {resolvedSrc && (
                            <img
                                ref={imageRef}
                                src={resolvedSrc}
                                alt="Crop source"
                                className="block h-full w-full object-fill"
                                draggable={false}
                                onLoad={(event) => {
                                    const width = event.currentTarget.naturalWidth;
                                    const height = event.currentTarget.naturalHeight;
                                    setIsLoadingImage(false);
                                    setNaturalSize({ width, height });
                                    updateDisplaySize(width, height);
                                }}
                                onError={() => {
                                    setIsLoadingImage(false);
                                    setError('无法加载该图片进行剪裁（原图链接可能已过期或跨域受限）。');
                                }}
                            />
                        )}
                        {crop && crop.width > 0 && crop.height > 0 && (
                            <div
                                className="absolute cursor-move border-2 border-lime-400 bg-transparent shadow-[0_0_0_9999px_rgba(0,0,0,0.55)]"
                                style={frameStyle}
                                onPointerDown={handleCropPointerDown}
                                data-crop-control="true"
                            >
                                {(['nw', 'ne', 'sw', 'se'] as const).map((handle) => (
                                    <span
                                        key={handle}
                                        className={`absolute h-3 w-3 rounded-sm border-2 border-white bg-lime-400 shadow ${
                                            handle.includes('n') ? '-top-1.5' : '-bottom-1.5'
                                        } ${
                                            handle.includes('w') ? '-left-1.5' : '-right-1.5'
                                        } ${
                                            handle === 'nw' || handle === 'se' ? 'cursor-nwse-resize' : 'cursor-nesw-resize'
                                        }`}
                                        data-crop-control="true"
                                        data-crop-handle={handle}
                                        onPointerDown={handleCropPointerDown}
                                    />
                                ))}
                            </div>
                        )}
                    </div>
                </div>

                {error && (
                    <div className="mt-3 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300">
                        {error}
                    </div>
                )}
                <div className="mt-4 flex items-center justify-between gap-3">
                    <span className={`text-[11px] ${isDark ? 'text-zinc-500' : 'text-gray-500'}`}>
                        {naturalSize.width && naturalSize.height
                            ? `Output: ${Math.round((crop?.width || 0) / displaySize.width * naturalSize.width)} x ${Math.round((crop?.height || 0) / displaySize.height * naturalSize.height)} px`
                            : error
                                ? '加载失败'
                                : 'Loading image...'}
                    </span>
                    <div className="flex gap-2">
                        <button
                            className={`rounded-lg border px-4 py-2 text-xs font-medium ${
                                isDark ? 'border-zinc-700 text-zinc-300 hover:bg-zinc-800' : 'border-gray-200 text-gray-700 hover:bg-gray-100'
                            }`}
                            onClick={onCancel}
                            disabled={isConfirming}
                            data-interactive="true"
                        >
                            Cancel
                        </button>
                        <button
                            className="rounded-lg bg-lime-600 px-4 py-2 text-xs font-semibold text-white hover:bg-lime-500 disabled:cursor-not-allowed disabled:opacity-50"
                            onClick={handleConfirm}
                            disabled={isConfirming || !crop || !naturalSize.width}
                            data-interactive="true"
                        >
                            {isConfirming ? 'Creating...' : 'Create Cropped Image'}
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
};
