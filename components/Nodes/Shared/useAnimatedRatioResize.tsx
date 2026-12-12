import React, { useCallback, useEffect, useRef, useState } from 'react';
import { NodeData } from '../../../types';
import { AspectRatioWireframe } from './NodeParamPopover';

interface NodeRect {
    x: number;
    y: number;
    width: number;
    height: number;
}

export interface UseAnimatedRatioResizeOptions {
    x: number;
    y: number;
    width: number;
    height: number;
    applyUpdates: (updates: Partial<NodeData>) => void;
    durationMs?: number;
}

const easeOutQuart = (t: number): number => 1 - Math.pow(1 - t, 4);

const formatRatioText = (ratio: string): string => (
    ratio === 'adaptive' || ratio === 'auto' ? '自适应' : ratio
);

export const useAnimatedRatioResize = ({
    x,
    y,
    width,
    height,
    applyUpdates,
    durationMs = 190,
}: UseAnimatedRatioResizeOptions) => {
    const liveRectRef = useRef<NodeRect>({ x, y, width, height });
    liveRectRef.current = { x, y, width, height };

    const rafIdRef = useRef<number | null>(null);
    const morphTimerRef = useRef<number | null>(null);
    const badgeHideTimerRef = useRef<number | null>(null);
    const badgeClearTimerRef = useRef<number | null>(null);
    const recentAppliedRectsRef = useRef<NodeRect[]>([]);

    const [isMorphingRatio, setIsMorphingRatio] = useState(false);
    const [morphBadgeRatio, setMorphBadgeRatio] = useState<string | null>(null);
    const [isBadgeVisible, setIsBadgeVisible] = useState(false);

    const cancelActiveAnimation = useCallback(() => {
        if (rafIdRef.current !== null) {
            window.cancelAnimationFrame(rafIdRef.current);
            rafIdRef.current = null;
        }
        if (morphTimerRef.current !== null) {
            window.clearTimeout(morphTimerRef.current);
            morphTimerRef.current = null;
        }
        if (badgeHideTimerRef.current !== null) {
            window.clearTimeout(badgeHideTimerRef.current);
            badgeHideTimerRef.current = null;
        }
        if (badgeClearTimerRef.current !== null) {
            window.clearTimeout(badgeClearTimerRef.current);
            badgeClearTimerRef.current = null;
        }
    }, []);

    useEffect(() => {
        return () => {
            cancelActiveAnimation();
        };
    }, [cancelActiveAnimation]);

    const triggerVisualFeedback = useCallback((ratio: string, morphDuration: number) => {
        setIsMorphingRatio(true);
        setMorphBadgeRatio(ratio);
        setIsBadgeVisible(true);

        morphTimerRef.current = window.setTimeout(() => {
            morphTimerRef.current = null;
            setIsMorphingRatio(false);
        }, morphDuration);

        badgeHideTimerRef.current = window.setTimeout(() => {
            badgeHideTimerRef.current = null;
            setIsBadgeVisible(false);
        }, Math.max(220, morphDuration + 60));

        badgeClearTimerRef.current = window.setTimeout(() => {
            badgeClearTimerRef.current = null;
            setMorphBadgeRatio(null);
        }, morphDuration + 280);
    }, []);

    const animateToRatio = useCallback((ratio: string) => {
        cancelActiveAnimation();

        const startRect = { ...liveRectRef.current };
        if (!ratio.includes(':')) {
            applyUpdates({ aspectRatio: ratio });
            triggerVisualFeedback(ratio, 180);
            return;
        }

        const [wStr, hStr] = ratio.split(':');
        const wR = parseFloat(wStr);
        const hR = parseFloat(hStr);
        if (!Number.isFinite(wR) || !Number.isFinite(hR) || hR <= 0 || wR <= 0) {
            applyUpdates({ aspectRatio: ratio });
            triggerVisualFeedback(ratio, 180);
            return;
        }

        const currentShort = Math.min(startRect.width, startRect.height);
        const baseSize = Math.max(currentShort, 400);
        const r = wR / hR;

        const targetW = Math.round(r >= 1 ? baseSize * r : baseSize);
        const targetH = Math.round(r >= 1 ? baseSize : baseSize / r);
        const anchorCenterX = startRect.x + startRect.width / 2;
        const targetX = Math.round(anchorCenterX - targetW / 2);

        const prefersReducedMotion =
            typeof window !== 'undefined' &&
            typeof window.matchMedia === 'function' &&
            window.matchMedia('(prefers-reduced-motion: reduce)').matches;

        if (
            prefersReducedMotion ||
            (Math.abs(targetW - startRect.width) < 1 && Math.abs(targetH - startRect.height) < 1)
        ) {
            applyUpdates({
                aspectRatio: ratio,
                x: targetX,
                width: targetW,
                height: targetH,
            });
            triggerVisualFeedback(ratio, 160);
            return;
        }

        // Commit ratio metadata immediately so toolbar pill, price, and wireframe update at 0ms
        applyUpdates({ aspectRatio: ratio });
        triggerVisualFeedback(ratio, durationMs + 20);

        recentAppliedRectsRef.current = [startRect];
        let lastSentRect = startRect;
        let startTime: number | null = null;

        const step = (now: number) => {
            const live = liveRectRef.current;
            const matchesRecent = recentAppliedRectsRef.current.some(
                (item) =>
                    item.x === live.x &&
                    item.y === live.y &&
                    item.width === live.width &&
                    item.height === live.height,
            );
            if (!matchesRecent) {
                // External drag or manual resize occurred mid-animation; yield cleanly
                rafIdRef.current = null;
                return;
            }

            if (startTime === null) startTime = now;
            const elapsed = now - startTime;
            const progress = Math.min(1, elapsed / Math.max(1, durationMs));
            const eased = easeOutQuart(progress);

            const curW = progress >= 1
                ? targetW
                : Math.round(startRect.width + (targetW - startRect.width) * eased);
            const curH = progress >= 1
                ? targetH
                : Math.round(startRect.height + (targetH - startRect.height) * eased);
            const curX = progress >= 1
                ? targetX
                : Math.round(anchorCenterX - curW / 2);

            if (
                curX !== lastSentRect.x ||
                curW !== lastSentRect.width ||
                curH !== lastSentRect.height
            ) {
                const nextRect: NodeRect = {
                    x: curX,
                    y: startRect.y,
                    width: curW,
                    height: curH,
                };
                lastSentRect = nextRect;
                recentAppliedRectsRef.current = [
                    ...recentAppliedRectsRef.current.slice(-5),
                    nextRect,
                ];
                applyUpdates({ x: curX, width: curW, height: curH });
            }

            if (progress < 1) {
                rafIdRef.current = window.requestAnimationFrame(step);
            } else {
                rafIdRef.current = null;
            }
        };

        rafIdRef.current = window.requestAnimationFrame(step);
    }, [applyUpdates, cancelActiveAnimation, durationMs, triggerVisualFeedback]);

    return {
        animateToRatio,
        isMorphingRatio,
        morphBadgeRatio,
        isBadgeVisible,
    };
};

interface RatioMorphOverlayProps {
    ratio: string | null;
    isMorphing: boolean;
    isVisible: boolean;
    isDark: boolean;
}

export const RatioMorphOverlay: React.FC<RatioMorphOverlayProps> = ({
    ratio,
    isMorphing,
    isVisible,
    isDark,
}) => {
    if (!ratio && !isMorphing) return null;

    return (
        <div className="absolute inset-0 pointer-events-none z-20 flex items-center justify-center rounded-xl overflow-hidden">
            {/* Soft perimeter highlight during ratio transition */}
            <div
                className={`absolute inset-0 rounded-xl border transition-opacity duration-200 ease-out ${
                    isMorphing ? 'opacity-100' : 'opacity-0'
                } ${
                    isDark
                        ? 'border-lime-400/50 bg-lime-400/[0.04] shadow-[inset_0_0_28px_rgba(163,230,53,0.12)]'
                        : 'border-lime-500/50 bg-lime-500/[0.04] shadow-[inset_0_0_24px_rgba(132,204,22,0.12)]'
                }`}
            />

            {/* Centered frosted viewfinder badge */}
            {ratio && (
                <div
                    className={`relative px-3 py-1.5 rounded-full border backdrop-blur-md shadow-lg flex items-center gap-2 transition-all duration-200 ease-out ${
                        isVisible ? 'opacity-100 scale-100' : 'opacity-0 scale-95'
                    } ${
                        isDark
                            ? 'bg-black/75 border-white/15 text-zinc-100'
                            : 'bg-white/90 border-black/10 text-gray-800'
                    }`}
                >
                    <AspectRatioWireframe ratio={ratio} isDark={isDark} active size={14} />
                    <span className="text-[11px] font-semibold tabular-nums tracking-wide">
                        {formatRatioText(ratio)}
                    </span>
                </div>
            )}
        </div>
    );
};
