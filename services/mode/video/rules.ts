
import { VideoModelRules, VideoConstraints } from "../types";
import { getModelConfig } from "../config";
import { SD20_HY_MODEL_ID, SD25_AZ_MODEL_ID, SD25_FALLBACK_MODEL_ID, SD25_MF_MODEL_ID, SD25_TR_MODEL_ID } from "./sd25";
import { HAPPYWAN_MO_MODEL_ID, resolveHappyWanEffectiveModelId } from "./happywan";

export const videoModels = ['Veo 3.1 Fast', 'Veo 3.1 Pro', 'omni-flash', 'Hailuo 2.0', 'Hailuo 2.3', 'Minmax H3', 'Kling O1 Std', 'Kling O1 Pro', 'Jmeng 3.5', 'Kling 2.6 ProNS', 'Kling 2.6 ProYS', 'Kling 2.5 Std', 'Kling 2.5 Pro', 'Wan2.6', 'Wan2.5', 'HappyWan', 'HappyWan Prime', 'Doubao Video', 'Grok video 3', 'Vidu Q2 Pro', 'Vidu Q2 Turbo', 'Vidu Q3', 'Vidu Q3 Pro', 'Vidu Q3 Turbo', 'SD 2.0 Fast', 'SD 2.0', 'SD 2.5', 'SD 2.5 Fast'];
export const videoDurations = ['1s', '2s', '3s', '4s', '5s', '6s', '7s', '8s', '9s', '10s', '11s', '12s', '13s', '14s', '15s', '16s', '25s'];
const HAPPYWAN_DURATIONS = Array.from({ length: 42 }, (_, index) => `${index + 4}s`);
const SD25_DURATIONS = Array.from({ length: 27 }, (_, index) => `${index + 4}s`);

export const getVideoConstraints = (modelName: string, resolution: string | undefined, duration: string | undefined, inputCount: number, hasAudioOrVideoInput: boolean = false): VideoConstraints => {
    const isDoubaoVideo = modelName === 'Doubao Video';
    const isMinmaxH3 = modelName === 'Minmax H3';
    const isHailuo = modelName === 'Hailuo 2.0' || modelName === 'Hailuo 2.3';
    const isVeo = modelName === 'Veo 3.1 Fast' || modelName === 'Veo 3.1 Pro' || modelName === 'omni-flash';
    const isSeedance = modelName === 'Jmeng 3.5';
    const isKlingO1 = modelName === 'Kling O1 Std' || modelName === 'Kling O1 Pro';
    const isKlingStd = modelName.includes('Kling 2.');
    const isGrok = modelName === 'Grok Video' || modelName === 'Grok video 3';
    const isHappyWan = modelName === 'HappyWan';
    const isHappyWanMo =
        isHappyWan &&
        resolveHappyWanEffectiveModelId(getModelConfig('HappyWan').modelId, duration) === HAPPYWAN_MO_MODEL_ID;
    const isHappyWanPrime = modelName === 'HappyWan Prime';
    const isWan = !isHappyWan && !isHappyWanPrime && modelName.includes('Wan');
    const isVidu = modelName.startsWith('Vidu');
    const isViduQ3 = modelName === 'Vidu Q3' || modelName === 'Vidu Q3 Pro' || modelName === 'Vidu Q3 Turbo';
    const isViduQ2 = modelName === 'Vidu Q2 Pro' || modelName === 'Vidu Q2 Turbo';
    const isSD2 = modelName === 'SD 2.0';
    const isSD2Hy = isSD2 && String(getModelConfig('SD 2.0').modelId || '').trim() === SD20_HY_MODEL_ID;
    const isSD2Fast = modelName === 'SD 2.0 Fast';
    const isSD25 = modelName === 'SD 2.5';
    const sd25ModelId = isSD25 ? String(getModelConfig('SD 2.5').modelId || '').trim() : '';
    const isSD25Fallback = isSD25 && sd25ModelId === SD25_FALLBACK_MODEL_ID;
    const isSD25Az = isSD25 && sd25ModelId === SD25_AZ_MODEL_ID;
    const isSD25Mf = isSD25 && sd25ModelId === SD25_MF_MODEL_ID;
    const isSD25Tr = isSD25 && sd25ModelId === SD25_TR_MODEL_ID;
    const isSD25Fast = modelName === 'SD 2.5 Fast';

    let resOptions = ['480p', '720p', '1080p'];
    let disabledRes: string[] = [];
    let disabledRatios: string[] = [];
    let disabledDurations: string[] = [];

    if (isDoubaoVideo) {
        disabledRes = ['480p', ...(inputCount > 0 ? ['1080p'] : [])];
        disabledRatios = ['3:4', '4:3'];
        disabledDurations = videoDurations.filter(d => !['4s', '6s', '8s'].includes(d));
    } else if (isMinmaxH3) {
        resOptions = ['768p'];
        disabledRes = [];
        disabledRatios = ['1:1', '3:4', '4:3'];
        const allowed = ['3s', '4s', '5s', '6s', '7s', '8s', '9s', '10s', '11s', '12s', '13s', '14s', '15s'];
        disabledDurations = videoDurations.filter(d => !allowed.includes(d));
    } else if (isHailuo) {
        resOptions = ['768p', '1080p'];
        disabledRes = ['480p', '720p']; 
        disabledRatios = ['3:4', '4:3'];
        const allowed = ['6s', '10s'];
        disabledDurations = videoDurations.filter(d => !allowed.includes(d));
        if (resolution === '1080p' && inputCount > 0) {
             disabledDurations = videoDurations.filter(d => d !== '6s');
        }
    } else if (isVeo) {
        // Veo: disable 480p, disable 1:1/3:4/4:3 (keep only 16:9, 9:16), duration 8s only
        resOptions = ['720p', '4k'];
        disabledRes = ['480p', '1080p']; 
        disabledRatios = ['1:1', '3:4', '4:3'];
        disabledDurations = videoDurations.filter(d => d !== '8s');
    } else if (isSeedance) {
        disabledRes = []; 
        const allowed = ['5s', '7s', '10s']; 
        disabledDurations = videoDurations.filter(d => !allowed.includes(d));
    } else if (isKlingO1) {
        // Kling O1: 1080p only. Ratios 16:9, 9:16, 1:1. Duration 5s, 10s.
        resOptions = ['1080p'];
        disabledRes = ['480p', '720p'];
        disabledRatios = ['3:4', '4:3'];
        const allowed = ['5s', '10s'];
        disabledDurations = videoDurations.filter(d => !allowed.includes(d));
    } else if (isKlingStd) {
        // Kling 2.5 / 2.6
        resOptions = ['720p', '1080p'];
        disabledRes = ['480p'];
        disabledRatios = ['1:1', '3:4', '4:3']; // Only 16:9, 9:16
        const allowed = ['5s', '10s'];
        disabledDurations = videoDurations.filter(d => !allowed.includes(d));
    } else if (isGrok) {
        resOptions = ['720p', '1080p'];
        disabledRes = ['480p'];
        disabledRatios = [];
        const allowed = ['6s', '10s'];
        disabledDurations = videoDurations.filter(d => !allowed.includes(d));
    } else if (isHappyWanMo) {
        resOptions = ['720p', '1080p'];
        disabledRes = ['480p'];
        disabledRatios = ['adaptive'];
        disabledDurations = [];
    } else if (isHappyWan) {
        resOptions = ['480p', '720p', '1080p'];
        disabledRes = [];
        disabledRatios = [];
        disabledDurations = [];
    } else if (isHappyWanPrime) {
        resOptions = ['720p'];
        disabledRes = [];
        disabledRatios = [];
        disabledDurations = [];
    } else if (isWan) {
        // Wan: 720p, 1080p. Duration 5s, 10s.
        resOptions = ['720p', '1080p'];
        disabledRes = ['480p'];
        const allowed = ['5s', '10s'];
        disabledDurations = videoDurations.filter(d => !allowed.includes(d));
    } else if (isViduQ3) {
        // Vidu Q3: 720p, 1080p. Ratios: 1:1, 16:9, 9:16. Duration 1-16s.
        resOptions = ['720p', '1080p'];
        disabledRes = ['480p'];
        disabledRatios = ['3:4', '4:3'];
        const allowed = ['1s', '2s', '3s', '4s', '5s', '6s', '7s', '8s', '9s', '10s', '11s', '12s', '13s', '14s', '15s', '16s'];
        disabledDurations = videoDurations.filter(d => !allowed.includes(d));
    } else if (isViduQ2 || isVidu) {
        // Vidu Q2: 720p, 1080p. Ratios: 1:1, 16:9, 9:16. Duration 1-10s.
        resOptions = ['720p', '1080p'];
        disabledRes = ['480p'];
        disabledRatios = ['3:4', '4:3'];
        const allowed = ['1s', '2s', '3s', '4s', '5s', '6s', '7s', '8s', '9s', '10s'];
        disabledDurations = videoDurations.filter(d => !allowed.includes(d));
    } else if (isSD2Hy) {
        resOptions = ['720p'];
        disabledRes = ['480p', '1080p', '4K'];
        disabledRatios = ['4:3', '3:4', '21:9'];
        const allowed = ['4s', '5s', '6s', '7s', '8s', '9s', '10s', '11s', '12s', '13s', '14s', '15s'];
        disabledDurations = videoDurations.filter(d => !allowed.includes(d));
    } else if (isSD2) {
        resOptions = ['480p', '720p', '1080p', '4K'];
        disabledRes = [];
        disabledRatios = [];
        const allowed = ['4s', '5s', '6s', '7s', '8s', '9s', '10s', '11s', '12s', '13s', '14s', '15s'];
        disabledDurations = videoDurations.filter(d => !allowed.includes(d));
    } else if (isSD2Fast) {
        // SD 2.0 Fast (HJ-seedance-2.0-fast): 480p/720p, ratios incl. auto, duration 4-15s.
        resOptions = ['480p', '720p'];
        disabledRes = [];
        disabledRatios = [];
        const allowed = ['4s', '5s', '6s', '7s', '8s', '9s', '10s', '11s', '12s', '13s', '14s', '15s'];
        disabledDurations = videoDurations.filter(d => !allowed.includes(d));
    } else if (isSD25Fallback) {
        resOptions = ['720p'];
        disabledRes = ['480p', '1080p'];
        disabledRatios = [];
        const requiresMin5s = inputCount > 9 || hasAudioOrVideoInput;
        disabledDurations = requiresMin5s ? ['4s'] : [];
    } else if (isSD25Az) {
        resOptions = ['720p'];
        disabledRes = ['480p', '1080p'];
        disabledRatios = [];
        disabledDurations = [];
    } else if (isSD25Tr) {
        resOptions = ['720p'];
        disabledRes = ['480p', '1080p'];
        disabledRatios = [];
        disabledDurations = ['4s'];
    } else if (isSD25) {
        resOptions = ['480p', '720p', '1080p'];
        disabledRes = [];
        disabledRatios = [];
        disabledDurations = [];
    } else if (isSD25Fast) {
        resOptions = ['480p', '720p'];
        disabledRes = [];
        disabledRatios = [];
        disabledDurations = [];
    }

    return { resOptions, disabledRes, disabledRatios, disabledDurations };
};

export const getAutoCorrectedVideoSettings = (modelName: string, resolution: string | undefined, duration: string | undefined, inputCount: number, hasAudioOrVideoInput: boolean = false): { resolution?: string, duration?: string, aspectRatio?: string } => {
    const isMinmaxH3 = modelName === 'Minmax H3';
    const isHailuo = modelName === 'Hailuo 2.0' || modelName === 'Hailuo 2.3';
    const isVeo = modelName === 'Veo 3.1 Fast' || modelName === 'Veo 3.1 Pro' || modelName === 'omni-flash';
    const isSeedance = modelName === 'Jmeng 3.5';
    const isKlingO1 = modelName === 'Kling O1 Std' || modelName === 'Kling O1 Pro';
    const isKlingStd = modelName.includes('Kling 2.');
    const isGrok = modelName === 'Grok Video' || modelName === 'Grok video 3';
    const isHappyWan = modelName === 'HappyWan';
    const isHappyWanMo =
        isHappyWan &&
        resolveHappyWanEffectiveModelId(getModelConfig('HappyWan').modelId, duration) === HAPPYWAN_MO_MODEL_ID;
    const isHappyWanPrime = modelName === 'HappyWan Prime';
    const isWan = !isHappyWan && !isHappyWanPrime && modelName.includes('Wan');
    const isVidu = modelName.startsWith('Vidu');
    const isViduQ3 = modelName === 'Vidu Q3' || modelName === 'Vidu Q3 Pro' || modelName === 'Vidu Q3 Turbo';
    const isViduQ2 = modelName === 'Vidu Q2 Pro' || modelName === 'Vidu Q2 Turbo';
    const isSD2 = modelName === 'SD 2.0';
    const isSD2Hy = isSD2 && String(getModelConfig('SD 2.0').modelId || '').trim() === SD20_HY_MODEL_ID;
    const isSD2Fast = modelName === 'SD 2.0 Fast';
    const isSD25 = modelName === 'SD 2.5';
    const sd25ModelId = isSD25 ? String(getModelConfig('SD 2.5').modelId || '').trim() : '';
    const isSD25Fallback = isSD25 && sd25ModelId === SD25_FALLBACK_MODEL_ID;
    const isSD25Az = isSD25 && sd25ModelId === SD25_AZ_MODEL_ID;
    const isSD25Mf = isSD25 && sd25ModelId === SD25_MF_MODEL_ID;
    const isSD25Tr = isSD25 && sd25ModelId === SD25_TR_MODEL_ID;
    const isSD25Fast = modelName === 'SD 2.5 Fast';
    
    let updates: { resolution?: string, duration?: string, aspectRatio?: string } = {};

    if (isMinmaxH3) {
         if (resolution !== '768p') updates.resolution = '768p';
         const allowed = ['3s', '4s', '5s', '6s', '7s', '8s', '9s', '10s', '11s', '12s', '13s', '14s', '15s'];
         if (!allowed.includes(duration || '')) updates.duration = '5s';
    } else if (isHailuo) {
         if (resolution === '480p' || resolution === '720p') {
             updates.resolution = '768p';
         }
         const currentDur = duration || '5s';
         if (resolution === '1080p' && inputCount > 0) {
             if (currentDur !== '6s') updates.duration = '6s';
         } else {
             if (!['6s', '10s'].includes(currentDur)) updates.duration = '6s';
         }
    } else if (isVeo) {
        if (!['720p', '4k'].includes((resolution || '').toLowerCase())) updates.resolution = '720p';
        if (duration !== '8s') updates.duration = '8s';
    } else if (isSeedance) {
        if (!['5s', '7s', '10s'].includes(duration || '')) updates.duration = '5s';
    } else if (isKlingO1) {
        if (resolution !== '1080p') updates.resolution = '1080p';
        if (!['5s', '10s'].includes(duration || '')) updates.duration = '5s';
    } else if (isKlingStd) {
        if (!['5s', '10s'].includes(duration || '')) updates.duration = '5s';
        if (resolution === '480p') updates.resolution = '720p';
    } else if (isGrok) {
        if (!['720p', '1080p'].includes(resolution || '')) updates.resolution = '720p';
        if (!['6s', '10s'].includes(duration || '')) updates.duration = '6s';
    } else if (isHappyWanMo) {
        if (!['720p', '1080p'].includes(resolution || '')) updates.resolution = '720p';
        if (!HAPPYWAN_DURATIONS.includes(duration || '')) updates.duration = '4s';
    } else if (isHappyWan) {
        if (!['480p', '720p', '1080p'].includes(resolution || '')) updates.resolution = '720p';
        if (!HAPPYWAN_DURATIONS.includes(duration || '')) updates.duration = '5s';
    } else if (isHappyWanPrime) {
        if (resolution !== '720p') updates.resolution = '720p';
        if (!HAPPYWAN_DURATIONS.includes(duration || '')) updates.duration = '5s';
    } else if (isWan) {
        if (resolution === '480p') updates.resolution = '720p';
        if (!['5s', '10s'].includes(duration || '')) updates.duration = '5s';
    } else if (isViduQ3) {
        if (resolution === '480p') updates.resolution = '720p';
        if (!['1s', '2s', '3s', '4s', '5s', '6s', '7s', '8s', '9s', '10s', '11s', '12s', '13s', '14s', '15s', '16s'].includes(duration || '')) updates.duration = '5s';
    } else if (isViduQ2 || isVidu) {
        if (resolution === '480p') updates.resolution = '720p';
        if (!['1s', '2s', '3s', '4s', '5s', '6s', '7s', '8s', '9s', '10s'].includes(duration || '')) updates.duration = '5s';
    } else if (isSD2Hy) {
        if (resolution !== '720p') updates.resolution = '720p';
        if (!['4s', '5s', '6s', '7s', '8s', '9s', '10s', '11s', '12s', '13s', '14s', '15s'].includes(duration || '')) updates.duration = '4s';
    } else if (isSD2) {
        if (!['480p', '720p', '1080p', '4K'].includes(resolution || '')) updates.resolution = '480p';
        if (!['4s', '5s', '6s', '7s', '8s', '9s', '10s', '11s', '12s', '13s', '14s', '15s'].includes(duration || '')) updates.duration = '4s';
    } else if (isSD2Fast) {
        if (!['480p', '720p'].includes(resolution || '')) updates.resolution = '720p';
        if (!['4s', '5s', '6s', '7s', '8s', '9s', '10s', '11s', '12s', '13s', '14s', '15s'].includes(duration || '')) updates.duration = '5s';
    } else if (isSD25Fallback) {
        if (resolution !== '720p') updates.resolution = '720p';
        const requiresMin5s = inputCount > 9 || hasAudioOrVideoInput;
        const parsed = parseInt(String(duration || ''), 10);
        if (!SD25_DURATIONS.includes(duration || '')) {
            updates.duration = requiresMin5s ? '5s' : '4s';
        } else if (requiresMin5s && parsed < 5) {
            updates.duration = '5s';
        }
    } else if (isSD25Az) {
        if (resolution !== '720p') updates.resolution = '720p';
        if (!SD25_DURATIONS.includes(duration || '')) updates.duration = '5s';
    } else if (isSD25Tr) {
        if (resolution !== '720p') updates.resolution = '720p';
        const allowedTrDurations = SD25_DURATIONS.filter(d => d !== '4s');
        if (!allowedTrDurations.includes(duration || '')) {
            updates.duration = duration === '4s' ? '5s' : '30s';
        }
    } else if (isSD25Mf) {
        if (!['480p', '720p', '1080p'].includes(resolution || '')) updates.resolution = '480p';
        if (!SD25_DURATIONS.includes(duration || '')) updates.duration = '4s';
    } else if (isSD25) {
        if (!['480p', '720p', '1080p'].includes(resolution || '')) updates.resolution = '720p';
        if (!SD25_DURATIONS.includes(duration || '')) updates.duration = '5s';
    } else if (isSD25Fast) {
        if (!['480p', '720p'].includes(resolution || '')) updates.resolution = '480p';
        if (!SD25_DURATIONS.includes(duration || '')) updates.duration = '5s';
    }
    return updates;
};
