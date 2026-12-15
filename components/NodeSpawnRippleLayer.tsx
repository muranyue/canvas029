import React, { useEffect, useRef } from 'react';
import { CanvasTransform } from '../types';

export interface NodeSpawnRipplePayload {
    x: number;
    y: number;
    width: number;
    height: number;
}

type RippleListener = (payload: NodeSpawnRipplePayload) => void;

const rippleListeners = new Set<RippleListener>();

export const emitNodeSpawnRipple = (payload: NodeSpawnRipplePayload): void => {
    for (const listener of rippleListeners) {
        try {
            listener(payload);
        } catch {
            // Ignore listener errors
        }
    }
};

interface ActiveRipple extends NodeSpawnRipplePayload {
    startedAt: number;
}

interface NodeSpawnRippleLayerProps {
    transform: CanvasTransform;
    viewportSize: { width: number; height: number };
    isDark: boolean;
    containerRef: React.RefObject<HTMLDivElement | null>;
}

const GRID_STEP_PX = 20;
const GRID_OFFSET_PX = 10; // Matches CSS radial-gradient center inside 20x20 .grid-pattern tile
const RIPPLE_DURATION_MS = 860;
const MAX_CONCURRENT_RIPPLES = 8;

const NodeSpawnRippleLayerComponent: React.FC<NodeSpawnRippleLayerProps> = ({
    transform,
    viewportSize,
    isDark,
    containerRef,
}) => {
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const ripplesRef = useRef<ActiveRipple[]>([]);
    const rafRef = useRef<number | null>(null);

    const transformRef = useRef(transform);
    transformRef.current = transform;

    const viewportSizeRef = useRef(viewportSize);
    viewportSizeRef.current = viewportSize;

    const isDarkRef = useRef(isDark);
    isDarkRef.current = isDark;

    useEffect(() => {
        const stopAndClear = () => {
            if (rafRef.current !== null) {
                window.cancelAnimationFrame(rafRef.current);
                rafRef.current = null;
            }
            const canvas = canvasRef.current;
            if (!canvas) return;
            const ctx = canvas.getContext('2d');
            if (!ctx) return;
            ctx.setTransform(1, 0, 0, 1, 0, 0);
            ctx.clearRect(0, 0, canvas.width, canvas.height);
        };

        const renderFrame = (now: number) => {
            rafRef.current = null;
            const active = ripplesRef.current;
            if (active.length === 0) {
                stopAndClear();
                return;
            }

            const canvas = canvasRef.current;
            const ctx = canvas?.getContext('2d');
            if (!canvas || !ctx) {
                ripplesRef.current = [];
                return;
            }

            const vp = viewportSizeRef.current;
            const cssWidth = Math.max(1, Math.round(vp.width || containerRef.current?.clientWidth || window.innerWidth));
            const cssHeight = Math.max(1, Math.round(vp.height || containerRef.current?.clientHeight || window.innerHeight));
            const dpr = Math.min(window.devicePixelRatio || 1, 2);
            const targetWidth = Math.round(cssWidth * dpr);
            const targetHeight = Math.round(cssHeight * dpr);

            if (canvas.width !== targetWidth || canvas.height !== targetHeight) {
                canvas.width = targetWidth;
                canvas.height = targetHeight;
            }

            ctx.setTransform(1, 0, 0, 1, 0, 0);
            ctx.clearRect(0, 0, targetWidth, targetHeight);
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

            const t = transformRef.current;
            const dark = isDarkRef.current;
            const remaining: ActiveRipple[] = [];

            for (const ripple of active) {
                const elapsed = now - ripple.startedAt;
                if (elapsed >= RIPPLE_DURATION_MS) continue;
                remaining.push(ripple);

                const p = Math.max(0, Math.min(1, elapsed / RIPPLE_DURATION_MS));
                const eased = 1 - Math.pow(1 - p, 2.5);
                const fadeIn = Math.min(1, p / 0.14);
                const fadeOut = Math.pow(1 - p, 1.35);
                const envelope = fadeIn * fadeOut;
                if (envelope <= 0.004) continue;

                const screenX = t.x + ripple.x * t.k;
                const screenY = t.y + ripple.y * t.k;
                const screenW = ripple.width * t.k;
                const screenH = ripple.height * t.k;
                const scx = screenX + screenW / 2;
                const scy = screenY + screenH / 2;
                const hw = screenW / 2;
                const hh = screenH / 2;
                const cornerR = Math.min(18, hw * 0.25, hh * 0.25);

                // Compact bounded spread (~5-6 grid dots around the node, scaled gently with zoom)
                const maxSpread = Math.max(56, Math.min(116, 102 * Math.sqrt(Math.max(0.25, t.k))));
                const waveDist = eased * maxSpread;
                const bandSigma = Math.max(24, maxSpread * 0.34);
                const maxReach = maxSpread + bandSigma * 1.1;

                const minX = Math.max(0, scx - hw - maxReach);
                const maxX = Math.min(cssWidth, scx + hw + maxReach);
                const minY = Math.max(0, scy - hh - maxReach);
                const maxY = Math.min(cssHeight, scy + hh + maxReach);
                if (minX >= maxX || minY >= maxY) continue;

                const startCol = Math.max(0, Math.floor((minX - GRID_OFFSET_PX) / GRID_STEP_PX));
                const endCol = Math.ceil((maxX - GRID_OFFSET_PX) / GRID_STEP_PX);
                const startRow = Math.max(0, Math.floor((minY - GRID_OFFSET_PX) / GRID_STEP_PX));
                const endRow = Math.ceil((maxY - GRID_OFFSET_PX) / GRID_STEP_PX);

                const innerHalfW = Math.max(0, hw - cornerR);
                const innerHalfH = Math.max(0, hh - cornerR);

                for (let row = startRow; row <= endRow; row++) {
                    const dotY = GRID_OFFSET_PX + row * GRID_STEP_PX;
                    const dy = Math.abs(dotY - scy);
                    const qy = Math.max(dy - innerHalfH, 0);

                    for (let col = startCol; col <= endCol; col++) {
                        const dotX = GRID_OFFSET_PX + col * GRID_STEP_PX;
                        const dx = Math.abs(dotX - scx);
                        const qx = Math.max(dx - innerHalfW, 0);

                        // Signed distance outside the rounded node border
                        const distOutside = Math.hypot(qx, qy) - cornerR;
                        if (distOutside < -10 || distOutside > maxReach) continue;

                        const delta = distOutside - waveDist;
                        const ring = Math.exp(-(delta * delta) / (2 * bandSigma * bandSigma));
                        const outerFalloff = distOutside <= maxSpread
                            ? 1
                            : Math.max(0, 1 - (distOutside - maxSpread) / (bandSigma * 1.1));
                        const intensity = ring * envelope * outerFalloff;
                        if (intensity < 0.03) continue;

                        const dotRadius = 1.05 + intensity * 0.9;

                        if (intensity > 0.22) {
                            ctx.fillStyle = dark
                                ? `rgba(163, 230, 53, ${(intensity * 0.24).toFixed(3)})`
                                : `rgba(132, 204, 22, ${(intensity * 0.20).toFixed(3)})`;
                            ctx.beginPath();
                            ctx.arc(dotX, dotY, dotRadius + 1.9, 0, Math.PI * 2);
                            ctx.fill();
                        }

                        ctx.fillStyle = dark
                            ? `rgba(190, 242, 100, ${(intensity * 0.94).toFixed(3)})`
                            : `rgba(101, 163, 13, ${(intensity * 0.86).toFixed(3)})`;
                        ctx.beginPath();
                        ctx.arc(dotX, dotY, dotRadius, 0, Math.PI * 2);
                        ctx.fill();
                    }
                }
            }

            ripplesRef.current = remaining;
            if (remaining.length > 0) {
                rafRef.current = window.requestAnimationFrame(renderFrame);
            } else {
                stopAndClear();
            }
        };

        const handleSpawn: RippleListener = (payload) => {
            if (document.hidden) return;
            const next = ripplesRef.current;
            next.push({
                ...payload,
                startedAt: performance.now(),
            });
            if (next.length > MAX_CONCURRENT_RIPPLES) {
                next.splice(0, next.length - MAX_CONCURRENT_RIPPLES);
            }
            if (rafRef.current === null) {
                rafRef.current = window.requestAnimationFrame(renderFrame);
            }
        };

        rippleListeners.add(handleSpawn);
        return () => {
            rippleListeners.delete(handleSpawn);
            ripplesRef.current = [];
            stopAndClear();
        };
    }, [containerRef]);

    return (
        <canvas
            ref={canvasRef}
            className="absolute inset-0 w-full h-full pointer-events-none z-0"
        />
    );
};

export const NodeSpawnRippleLayer = React.memo(NodeSpawnRippleLayerComponent);
