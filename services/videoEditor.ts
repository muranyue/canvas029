export const formatTimecode = (seconds: number): string => {
    const safe = Number.isFinite(seconds) && seconds > 0 ? seconds : 0;
    const mins = Math.floor(safe / 60);
    const secs = Math.floor(safe % 60);
    const centis = Math.floor((safe - Math.floor(safe)) * 100);
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(centis).padStart(2, '0')}`;
};

export const formatCompactSeconds = (seconds: number): string => {
    const safe = Number.isFinite(seconds) && seconds > 0 ? seconds : 0;
    return `${safe.toFixed(1)}s`;
};

export const blobToDataUrl = (blob: Blob): Promise<string> =>
    new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onloadend = () => {
            if (typeof reader.result === 'string' && reader.result.length > 0) {
                resolve(reader.result);
            } else {
                reject(new Error('无法读取媒体数据。'));
            }
        };
        reader.onerror = () => reject(new Error('读取媒体数据失败。'));
        reader.readAsDataURL(blob);
    });

const assertValidVideoBlob = (blob: Blob) => {
    const mime = (blob.type || '').toLowerCase();
    if (!blob.size || mime.includes('text/html') || mime.includes('application/json') || mime.includes('text/plain')) {
        throw new Error('响应不是有效的视频文件。');
    }
};

const fetchVideoBlob = async (url: string, init: RequestInit): Promise<Blob> => {
    const res = await fetch(url, init);
    if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
    }
    const blob = await res.blob();
    assertValidVideoBlob(blob);
    return blob;
};

export const resolveVideoToSafeBlob = async (
    source: string,
    signal?: AbortSignal,
): Promise<{ blob: Blob; objectUrl: string; revoke: () => void }> => {
    const trimmed = String(source || '').trim();
    if (!trimmed) {
        throw new Error('视频源为空。');
    }

    let blob: Blob | null = null;
    if (!/^https?:\/\//i.test(trimmed)) {
        blob = await fetchVideoBlob(trimmed, { signal });
    } else {
        try {
            blob = await fetchVideoBlob(trimmed, {
                mode: 'cors',
                credentials: 'omit',
                signal,
            });
        } catch (directError) {
            if (signal?.aborted) throw directError;
            blob = await fetchVideoBlob(`/__video_proxy?url=${encodeURIComponent(trimmed)}`, { signal });
        }
    }

    const objectUrl = URL.createObjectURL(blob);
    return {
        blob,
        objectUrl,
        revoke: () => URL.revokeObjectURL(objectUrl),
    };
};

export const captureVideoFrame = (video: HTMLVideoElement): { dataUrl: string; width: number; height: number } => {
    const width = video.videoWidth || 0;
    const height = video.videoHeight || 0;
    if (!width || !height) {
        throw new Error('视频画面尚未加载完成，无法截帧。');
    }
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
        throw new Error('无法创建画布上下文。');
    }
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(video, 0, 0, width, height);
    return {
        dataUrl: canvas.toDataURL('image/png'),
        width,
        height,
    };
};

const seekVideoTo = (video: HTMLVideoElement, time: number, signal?: AbortSignal): Promise<void> =>
    new Promise((resolve, reject) => {
        if (signal?.aborted) {
            reject(new DOMException('Aborted', 'AbortError'));
            return;
        }
        const safeTime = Math.max(0, time);
        if (Math.abs(video.currentTime - safeTime) < 0.01 && video.readyState >= 2) {
            resolve();
            return;
        }
        let settled = false;
        const cleanup = () => {
            video.removeEventListener('seeked', onSeeked);
            video.removeEventListener('error', onError);
            signal?.removeEventListener('abort', onAbort);
        };
        const onSeeked = () => {
            if (settled) return;
            settled = true;
            cleanup();
            resolve();
        };
        const onError = () => {
            if (settled) return;
            settled = true;
            cleanup();
            reject(new Error('视频定位失败。'));
        };
        const onAbort = () => {
            if (settled) return;
            settled = true;
            cleanup();
            reject(new DOMException('Aborted', 'AbortError'));
        };
        video.addEventListener('seeked', onSeeked);
        video.addEventListener('error', onError);
        signal?.addEventListener('abort', onAbort, { once: true });
        video.currentTime = safeTime;
    });

const waitForVideoMetadata = (video: HTMLVideoElement, signal?: AbortSignal): Promise<void> =>
    new Promise((resolve, reject) => {
        if (signal?.aborted) {
            reject(new DOMException('Aborted', 'AbortError'));
            return;
        }
        if (video.readyState >= 1 && Number.isFinite(video.duration) && video.duration > 0) {
            resolve();
            return;
        }
        let settled = false;
        const cleanup = () => {
            video.removeEventListener('loadedmetadata', onLoaded);
            video.removeEventListener('error', onError);
            signal?.removeEventListener('abort', onAbort);
        };
        const onLoaded = () => {
            if (settled) return;
            settled = true;
            cleanup();
            resolve();
        };
        const onError = () => {
            if (settled) return;
            settled = true;
            cleanup();
            reject(new Error('无法读取视频元数据。'));
        };
        const onAbort = () => {
            if (settled) return;
            settled = true;
            cleanup();
            reject(new DOMException('Aborted', 'AbortError'));
        };
        video.addEventListener('loadedmetadata', onLoaded);
        video.addEventListener('error', onError);
        signal?.addEventListener('abort', onAbort, { once: true });
    });

export const extractTimelineThumbnails = async (
    objectUrl: string,
    duration: number,
    count = 10,
    signal?: AbortSignal,
): Promise<string[]> => {
    if (!objectUrl || !Number.isFinite(duration) || duration <= 0 || count <= 0) {
        return [];
    }

    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';
    video.src = objectUrl;

    try {
        await waitForVideoMetadata(video, signal);
        const videoWidth = video.videoWidth || 320;
        const videoHeight = video.videoHeight || 180;
        const thumbWidth = 128;
        const thumbHeight = Math.max(48, Math.round((thumbWidth * videoHeight) / videoWidth));
        const canvas = document.createElement('canvas');
        canvas.width = thumbWidth;
        canvas.height = thumbHeight;
        const ctx = canvas.getContext('2d');
        if (!ctx) return [];

        const maxSeek = Math.max(0, duration - 0.05);
        const results: string[] = [];
        for (let i = 0; i < count; i++) {
            if (signal?.aborted) break;
            const ratio = count === 1 ? 0 : i / (count - 1);
            const targetTime = Math.min(maxSeek, ratio * maxSeek);
            await seekVideoTo(video, targetTime, signal);
            if (signal?.aborted) break;
            ctx.drawImage(video, 0, 0, thumbWidth, thumbHeight);
            results.push(canvas.toDataURL('image/jpeg', 0.65));
        }
        return results;
    } catch {
        return [];
    } finally {
        video.pause();
        video.removeAttribute('src');
        video.load();
    }
};

const pickBestRecorderMimeType = (): string => {
    if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
        return '';
    }
    const candidates = [
        'video/mp4;codecs=avc1,mp4a.40.2',
        'video/mp4',
        'video/webm;codecs=vp9,opus',
        'video/webm;codecs=vp8,opus',
        'video/webm',
    ];
    for (const candidate of candidates) {
        if (MediaRecorder.isTypeSupported(candidate)) {
            return candidate;
        }
    }
    return '';
};

const trimVideoInBrowser = async (options: {
    blob: Blob;
    startTime: number;
    endTime: number;
    onProgress?: (pct: number) => void;
    signal?: AbortSignal;
}): Promise<{ dataUrl: string; duration: number; mimeType: string; engine: 'browser' }> => {
    const { blob, startTime, endTime, onProgress, signal } = options;
    const duration = Math.max(0.05, endTime - startTime);
    const objectUrl = URL.createObjectURL(blob);
    const video = document.createElement('video');
    video.playsInline = true;
    video.preload = 'auto';
    video.src = objectUrl;

    let audioCtx: AudioContext | null = null;
    let rafId: number | null = null;
    let recorder: MediaRecorder | null = null;

    try {
        await waitForVideoMetadata(video, signal);
        const width = video.videoWidth || 1280;
        const height = video.videoHeight || 720;
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
            throw new Error('无法创建视频剪辑画布。');
        }
        if (typeof canvas.captureStream !== 'function' || typeof MediaRecorder === 'undefined') {
            throw new Error('当前浏览器不支持客户端视频录制剪辑。');
        }

        await seekVideoTo(video, startTime, signal);

        const canvasStream = canvas.captureStream(30);
        const combinedTracks: MediaStreamTrack[] = [...canvasStream.getVideoTracks()];

        try {
            const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
            if (AudioCtx) {
                audioCtx = new AudioCtx();
                if (audioCtx.state === 'suspended') {
                    await audioCtx.resume();
                }
                const sourceNode = audioCtx.createMediaElementSource(video);
                const destNode = audioCtx.createMediaStreamDestination();
                sourceNode.connect(destNode);
                combinedTracks.push(...destNode.stream.getAudioTracks());
            }
        } catch {
            // Proceed with video-only stream when audio routing is unavailable
            video.muted = true;
        }

        const combinedStream = new MediaStream(combinedTracks);
        const mimeType = pickBestRecorderMimeType();
        const chunks: Blob[] = [];
        recorder = mimeType
            ? new MediaRecorder(combinedStream, { mimeType, videoBitsPerSecond: 6_000_000 })
            : new MediaRecorder(combinedStream, { videoBitsPerSecond: 6_000_000 });

        const recordingDone = new Promise<Blob>((resolve, reject) => {
            if (!recorder) {
                reject(new Error('视频录制器初始化失败。'));
                return;
            }
            recorder.ondataavailable = (event) => {
                if (event.data && event.data.size > 0) {
                    chunks.push(event.data);
                }
            };
            recorder.onerror = () => reject(new Error('浏览器视频剪辑录制失败。'));
            recorder.onstop = () => {
                const resolvedMime = recorder?.mimeType || mimeType || 'video/webm';
                resolve(new Blob(chunks, { type: resolvedMime }));
            };
        });

        const drawFrame = () => {
            ctx.drawImage(video, 0, 0, width, height);
        };
        drawFrame();

        recorder.start(100);
        onProgress?.(5);
        await video.play();

        await new Promise<void>((resolve, reject) => {
            let finished = false;
            const finish = () => {
                if (finished) return;
                finished = true;
                if (rafId !== null) {
                    cancelAnimationFrame(rafId);
                    rafId = null;
                }
                video.removeEventListener('ended', onEnded);
                signal?.removeEventListener('abort', onAbort);
                video.pause();
                resolve();
            };
            const onEnded = () => finish();
            const onAbort = () => {
                if (finished) return;
                finished = true;
                if (rafId !== null) {
                    cancelAnimationFrame(rafId);
                    rafId = null;
                }
                video.removeEventListener('ended', onEnded);
                video.pause();
                reject(new DOMException('Aborted', 'AbortError'));
            };
            video.addEventListener('ended', onEnded, { once: true });
            signal?.addEventListener('abort', onAbort, { once: true });

            const tick = () => {
                if (finished) return;
                drawFrame();
                const elapsed = Math.max(0, video.currentTime - startTime);
                const pct = Math.min(98, Math.max(5, Math.round((elapsed / duration) * 95)));
                onProgress?.(pct);
                if (video.currentTime >= endTime - 0.015 || video.ended) {
                    finish();
                    return;
                }
                rafId = requestAnimationFrame(tick);
            };
            rafId = requestAnimationFrame(tick);
        });

        if (recorder.state !== 'inactive') {
            recorder.stop();
        }
        const outBlob = await recordingDone;
        onProgress?.(100);
        const dataUrl = await blobToDataUrl(outBlob);
        return {
            dataUrl,
            duration,
            mimeType: outBlob.type || mimeType || 'video/webm',
            engine: 'browser',
        };
    } finally {
        if (rafId !== null) cancelAnimationFrame(rafId);
        if (recorder && recorder.state !== 'inactive') {
            try {
                recorder.stop();
            } catch {
                // Ignore
            }
        }
        video.pause();
        video.removeAttribute('src');
        video.load();
        if (audioCtx) {
            try {
                await audioCtx.close();
            } catch {
                // Ignore
            }
        }
        URL.revokeObjectURL(objectUrl);
    }
};

export const trimVideoSegment = async (options: {
    blob: Blob;
    startTime: number;
    endTime: number;
    onProgress?: (pct: number) => void;
    signal?: AbortSignal;
}): Promise<{ dataUrl: string; duration: number; mimeType: string; engine: 'ffmpeg' | 'browser' }> => {
    const { blob, startTime, endTime, onProgress, signal } = options;
    const duration = Math.max(0.05, endTime - startTime);
    onProgress?.(10);

    try {
        const res = await fetch(
            `/__video_trim?start=${encodeURIComponent(startTime.toFixed(3))}&end=${encodeURIComponent(endTime.toFixed(3))}`,
            {
                method: 'POST',
                headers: { 'Content-Type': 'application/octet-stream' },
                body: blob,
                signal,
            }
        );

        if (res.ok) {
            onProgress?.(85);
            const trimmedBlob = await res.blob();
            assertValidVideoBlob(trimmedBlob);
            const dataUrl = await blobToDataUrl(trimmedBlob);
            onProgress?.(100);
            return {
                dataUrl,
                duration,
                mimeType: trimmedBlob.type || 'video/mp4',
                engine: 'ffmpeg',
            };
        }

        if (res.status !== 501 && res.status !== 404) {
            let errText = '';
            try {
                const payload = await res.json();
                errText = payload?.error || '';
            } catch {
                errText = await res.text().catch(() => '');
            }
            throw new Error(errText || `视频剪辑失败 (${res.status})`);
        }
    } catch (error: any) {
        if (signal?.aborted || error?.name === 'AbortError') {
            throw error;
        }
        if (error instanceof Error && !error.message.includes('Failed to fetch') && !error.message.includes('FFMPEG_UNAVAILABLE')) {
            throw error;
        }
    }

    return await trimVideoInBrowser({ blob, startTime, endTime, onProgress, signal });
};
