import React, { useEffect, useRef, useState } from 'react';
import { NodeData } from '../../types';
import { isSupportedCanvasAudioFile } from '../../services/mode/video/sd2Assets';
import { extractAudioWaveform } from '../../services/audioWaveform';
import { Icons } from '../Icons';
import { EditableTitle } from './Shared/NodeComponents';

interface AudioNodeProps {
  data: NodeData;
  updateData: (id: string, updates: Partial<NodeData>) => void;
  onDownload?: (id: string) => void;
  onDelete?: (id: string) => void;
  isDark?: boolean;
}

const AUDIO_NODE_WIDTH = 400;
const AUDIO_NODE_HEIGHT = 225;

const formatAudioTime = (value: number): string => {
  if (!Number.isFinite(value) || value < 0) return '0:00.0';
  const minutes = Math.floor(value / 60);
  const seconds = Math.floor(value % 60);
  const tenths = Math.floor((value % 1) * 10);
  return `${minutes}:${String(seconds).padStart(2, '0')}.${tenths}`;
};

export const AudioNode: React.FC<AudioNodeProps> = ({
  data,
  updateData,
  onDownload,
  onDelete,
  isDark = true,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const audioRef = useRef<HTMLAudioElement>(null);
  const [localPreviewUrl, setLocalPreviewUrl] = useState('');
  const [duration, setDuration] = useState(0);
  const [currentTime, setCurrentTime] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isAnalyzingWaveform, setIsAnalyzingWaveform] = useState(false);
  const [waveformUnavailable, setWaveformUnavailable] = useState(false);

  useEffect(() => {
    if (data.width !== AUDIO_NODE_WIDTH || data.height !== AUDIO_NODE_HEIGHT || data.aspectRatio !== '16:9') {
      updateData(data.id, { width: AUDIO_NODE_WIDTH, height: AUDIO_NODE_HEIGHT, aspectRatio: '16:9' });
    }
  }, [data.id, data.width, data.height, data.aspectRatio, updateData]);

  useEffect(() => {
    if (!(data.audioFile instanceof File)) {
      setLocalPreviewUrl('');
      return;
    }

    const nextUrl = URL.createObjectURL(data.audioFile);
    setLocalPreviewUrl(nextUrl);
    return () => URL.revokeObjectURL(nextUrl);
  }, [data.audioFile]);

  const currentSrc = localPreviewUrl || data.audioSrc || '';

  useEffect(() => {
    setCurrentTime(0);
    setDuration(0);
    setIsPlaying(false);
  }, [currentSrc]);

  useEffect(() => {
    if (!currentSrc || currentSrc.startsWith('blob:') || data.audioWaveform?.length) {
      setIsAnalyzingWaveform(false);
      setWaveformUnavailable(false);
      return;
    }

    let cancelled = false;
    setIsAnalyzingWaveform(true);
    setWaveformUnavailable(false);

    void extractAudioWaveform(currentSrc)
      .then((audioWaveform) => {
        if (!cancelled) updateData(data.id, { audioWaveform });
      })
      .catch(() => {
        if (!cancelled) setWaveformUnavailable(true);
      })
      .finally(() => {
        if (!cancelled) setIsAnalyzingWaveform(false);
      });

    return () => {
      cancelled = true;
    };
  }, [currentSrc, data.audioWaveform, data.id, updateData]);

  const handleFile = (file?: File) => {
    if (!file || data.isUploadingAudio) return;
    if (!isSupportedCanvasAudioFile(file)) {
      updateData(data.id, { audioUploadError: 'Unsupported audio file.' });
      return;
    }

    setIsAnalyzingWaveform(true);
    setWaveformUnavailable(false);
    updateData(data.id, {
      audioSrc: undefined,
      audioFile: file,
      audioFileName: file.name,
      audioWaveform: undefined,
      audioAssetId: undefined,
      audioUrlExpiresAt: undefined,
      title: file.name.replace(/\.[^.]+$/, '') || file.name,
      isUploadingAudio: false,
      audioUploadError: undefined,
    });

    void extractAudioWaveform(file)
      .then((audioWaveform) => updateData(data.id, { audioWaveform }))
      .catch(() => setWaveformUnavailable(true))
      .finally(() => setIsAnalyzingWaveform(false));

  };

  const togglePlayback = async () => {
    const audio = audioRef.current;
    if (!audio || !currentSrc) return;
    if (!audio.paused) {
      audio.pause();
      return;
    }
    try {
      await audio.play();
    } catch (_error) {
      setIsPlaying(false);
    }
  };

  const seekFromPointer = (event: React.MouseEvent<HTMLDivElement>) => {
    const audio = audioRef.current;
    if (!audio || !duration) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
    audio.currentTime = ratio * duration;
    setCurrentTime(audio.currentTime);
  };

  const progress = duration > 0 ? Math.min(1, currentTime / duration) : 0;
  const toolbarBg = isDark ? 'bg-black/50 border-white/5 text-gray-400' : 'bg-white/60 border-black/5 text-gray-600';
  const panelBg = isDark ? 'bg-[#191a20] border-zinc-700/80' : 'bg-white border-gray-200';
  const activeWave = isDark ? 'bg-zinc-100' : 'bg-zinc-800';
  const idleWave = isDark ? 'bg-zinc-600/70' : 'bg-zinc-300';
  const softText = isDark ? 'text-zinc-400' : 'text-gray-500';

  return (
    <>
      <input
        ref={fileInputRef}
        type="file"
        hidden
        accept="audio/mpeg,audio/wav,audio/x-wav,audio/flac,audio/mp4,video/mp4,audio/aac,audio/ogg,.mp3,.wav,.mp4,.flac,.m4a,.aac,.ogg"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = '';
          handleFile(file);
        }}
      />

      <div className="absolute bottom-full left-0 w-full mb-2 flex items-center justify-between pointer-events-auto" onMouseDown={(event) => event.stopPropagation()} data-interactive="true">
        <div className={`flex min-w-0 items-center gap-2 pl-1 ${isDark ? 'text-zinc-200' : 'text-gray-700'}`}>
          <Icons.Music2 size={17} className="shrink-0" />
          <EditableTitle title={data.title || 'Audio'} onUpdate={(title) => updateData(data.id, { title })} isDark={isDark} />
        </div>
        <div className={`flex shrink-0 gap-1 rounded-lg border p-1 backdrop-blur-md ${toolbarBg}`} data-interactive="true">
          <button
            type="button"
            title={(data.audioFile || data.audioSrc) ? 'Replace audio' : 'Upload audio'}
            className={`rounded p-1 transition-colors ${data.isUploadingAudio ? 'cursor-wait opacity-60' : isDark ? 'hover:bg-zinc-800 hover:text-white' : 'hover:bg-gray-200 hover:text-black'}`}
            onClick={(event) => { event.stopPropagation(); if (!data.isUploadingAudio) fileInputRef.current?.click(); }}
            disabled={data.isUploadingAudio}
            data-interactive="true"
          >
            {data.isUploadingAudio ? <Icons.Loader2 size={12} className="animate-spin" /> : <Icons.Upload size={12} />}
          </button>
          <button
            type="button"
            title="Download audio"
            className={`rounded p-1 transition-colors ${!(data.audioFile || data.audioSrc) ? 'cursor-not-allowed opacity-35' : isDark ? 'hover:bg-zinc-800 hover:text-white' : 'hover:bg-gray-200 hover:text-black'}`}
            onClick={(event) => { event.stopPropagation(); if (data.audioFile || data.audioSrc) onDownload?.(data.id); }}
            disabled={!(data.audioFile || data.audioSrc)}
            data-interactive="true"
          >
            <Icons.Download size={12} />
          </button>
          <button
            type="button"
            title="Delete audio node"
            className={`rounded p-1 text-red-400 transition-colors ${isDark ? 'hover:bg-zinc-800' : 'hover:bg-gray-200'}`}
            onClick={(event) => { event.stopPropagation(); onDelete?.(data.id); }}
            data-interactive="true"
          >
            <Icons.Trash2 size={12} />
          </button>
        </div>
      </div>

      <div className={`relative h-full w-full overflow-hidden rounded-[24px] border shadow-lg ${panelBg}`}>
        {currentSrc ? (
          <div className="relative flex h-full flex-col px-7 pb-5 pt-6">
            <audio
              ref={audioRef}
              src={currentSrc}
              preload="metadata"
              onLoadedMetadata={(event) => setDuration(Number.isFinite(event.currentTarget.duration) ? event.currentTarget.duration : 0)}
              onDurationChange={(event) => setDuration(Number.isFinite(event.currentTarget.duration) ? event.currentTarget.duration : 0)}
              onTimeUpdate={(event) => setCurrentTime(event.currentTarget.currentTime || 0)}
              onPlay={() => setIsPlaying(true)}
              onPause={() => setIsPlaying(false)}
              onEnded={() => setIsPlaying(false)}
            />

            <div className="relative flex h-[112px] cursor-pointer items-center gap-[3px]" onClick={seekFromPointer} title="Seek audio">
              {data.audioWaveform?.length ? data.audioWaveform.map((height, index) => {
                const barProgress = index / Math.max(1, data.audioWaveform!.length - 1);
                return (
                  <span
                    key={index}
                    className={`min-w-[2px] flex-1 rounded-full transition-colors ${barProgress <= progress ? activeWave : idleWave}`}
                    style={{ height: `${height}%` }}
                  />
                );
              }) : (
                <div className={`flex w-full items-center justify-center gap-2 text-[10px] ${softText}`}>
                  {isAnalyzingWaveform ? <Icons.Loader2 size={14} className="animate-spin" /> : null}
                  <span>{isAnalyzingWaveform ? '正在分析波形' : waveformUnavailable ? '无法读取音频波形' : '等待波形数据'}</span>
                </div>
              )}
              <span
                className={`absolute bottom-1 top-1 w-[2px] rounded-full ${isDark ? 'bg-lime-400 shadow-[0_0_8px_rgba(163,230,53,0.8)]' : 'bg-lime-500 shadow-[0_0_6px_rgba(132,204,22,0.45)]'}`}
                style={{ left: `calc(${progress * 100}% - 1px)` }}
              />
            </div>

            <div className="relative mt-auto flex h-12 items-end">
              <div className={`pb-1 font-mono text-[13px] font-semibold tracking-wide ${softText}`}>
                {formatAudioTime(currentTime)} <span className="px-1 opacity-50">/</span> {formatAudioTime(duration)}
              </div>
              <button
                type="button"
                title={isPlaying ? 'Pause' : 'Play'}
                className={`absolute bottom-0 left-1/2 flex h-12 w-12 -translate-x-1/2 items-center justify-center rounded-full border-2 transition-all ${isDark ? 'border-zinc-400 text-zinc-100 hover:border-white hover:bg-white/5' : 'border-gray-400 text-gray-700 hover:border-gray-700 hover:bg-gray-50'}`}
                onClick={(event) => { event.stopPropagation(); void togglePlayback(); }}
              >
                {isPlaying ? <Icons.Pause size={19} fill="currentColor" /> : <Icons.Play size={19} fill="currentColor" className="ml-0.5" />}
              </button>
              {(data.isUploadingAudio || data.audioUploadError) && (
                <div
                  className={`ml-auto max-w-[120px] truncate pb-1 text-right text-[9px] ${data.audioUploadError ? 'text-red-400' : 'text-lime-400'}`}
                  title={data.audioUploadError || 'Uploading to tmpfiles.org before generation'}
                >
                  {data.audioUploadError ? 'Upload failed' : 'Uploading...'}
                </div>
              )}
            </div>
          </div>
        ) : (
          <button
            type="button"
            className={`flex h-full w-full flex-col items-center justify-center gap-3 transition-colors ${isDark ? 'text-zinc-500 hover:text-lime-300' : 'text-gray-500 hover:text-lime-600'}`}
            onClick={(event) => { event.stopPropagation(); fileInputRef.current?.click(); }}
            disabled={data.isUploadingAudio}
            data-interactive="true"
          >
            <span className={`flex h-16 w-16 items-center justify-center rounded-full border shadow-lg transition-all ${isDark ? 'border-zinc-700 bg-zinc-900 hover:border-lime-500/50 hover:bg-zinc-800' : 'border-gray-200 bg-gray-50 hover:border-lime-500/50 hover:bg-gray-100'}`}>
              {data.isUploadingAudio ? <Icons.Loader2 size={27} className="animate-spin" /> : <Icons.Upload size={27} />}
            </span>
            <span className="text-[11px] font-medium">点击上传音频</span>
            {data.audioUploadError && <span className="max-w-[280px] truncate text-[9px] text-red-400" title={data.audioUploadError}>上传失败，请重试</span>}
          </button>
        )}
      </div>
    </>
  );
};
