export const AUDIO_WAVEFORM_BAR_COUNT = 48;

const MIN_BAR_HEIGHT = 8;
const MAX_SAMPLES_PER_BAR = 1500;

const decodeAudio = async (arrayBuffer: ArrayBuffer): Promise<AudioBuffer> => {
  const AudioContextClass = window.AudioContext || (window as typeof window & {
    webkitAudioContext?: typeof AudioContext;
  }).webkitAudioContext;

  if (!AudioContextClass) throw new Error('Audio decoding is not supported in this browser.');

  const context = new AudioContextClass();
  try {
    return await context.decodeAudioData(arrayBuffer.slice(0));
  } finally {
    void context.close();
  }
};

const buildWaveform = (audioBuffer: AudioBuffer, barCount: number): number[] => {
  const channelCount = audioBuffer.numberOfChannels;
  const sampleCount = audioBuffer.length;
  if (!channelCount || !sampleCount) return Array(barCount).fill(MIN_BAR_HEIGHT);

  const channels = Array.from({ length: channelCount }, (_, index) => audioBuffer.getChannelData(index));
  const peaks = Array.from({ length: barCount }, (_, barIndex) => {
    const start = Math.floor((barIndex * sampleCount) / barCount);
    const end = Math.max(start + 1, Math.floor(((barIndex + 1) * sampleCount) / barCount));
    const stride = Math.max(1, Math.ceil((end - start) / MAX_SAMPLES_PER_BAR));
    let peak = 0;

    for (let sampleIndex = start; sampleIndex < end; sampleIndex += stride) {
      for (const channel of channels) {
        peak = Math.max(peak, Math.abs(channel[sampleIndex] || 0));
      }
    }

    return peak;
  });

  const sortedPeaks = [...peaks].sort((a, b) => a - b);
  const referencePeak = sortedPeaks[Math.floor((sortedPeaks.length - 1) * 0.95)] || sortedPeaks[sortedPeaks.length - 1] || 0;
  if (referencePeak <= 0) return Array(barCount).fill(MIN_BAR_HEIGHT);

  return peaks.map((peak) => {
    const normalized = Math.min(1, peak / referencePeak);
    return Math.round(MIN_BAR_HEIGHT + Math.sqrt(normalized) * (100 - MIN_BAR_HEIGHT));
  });
};

export const extractAudioWaveform = async (
  source: Blob | ArrayBuffer | string,
  barCount = AUDIO_WAVEFORM_BAR_COUNT,
): Promise<number[]> => {
  let arrayBuffer: ArrayBuffer;

  if (typeof source === 'string') {
    const response = await fetch(source);
    if (!response.ok) throw new Error(`Unable to load audio for waveform analysis (${response.status}).`);
    arrayBuffer = await response.arrayBuffer();
  } else if (source instanceof Blob) {
    arrayBuffer = await source.arrayBuffer();
  } else {
    arrayBuffer = source;
  }

  const audioBuffer = await decodeAudio(arrayBuffer);
  return buildWaveform(audioBuffer, barCount);
};
