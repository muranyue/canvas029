
export enum NodeType {
  TEXT_TO_IMAGE = 'TEXT_TO_IMAGE',
  TEXT_TO_VIDEO = 'TEXT_TO_VIDEO',
  AUDIO = 'AUDIO',
  CREATIVE_DESC = 'CREATIVE_DESC',
  ORIGINAL_IMAGE = 'ORIGINAL_IMAGE',
  GROUP = 'GROUP',
}

export interface NodeInputMedia {
  src: string;
  isVideo: boolean;
  isAudio?: boolean;
  title?: string;
  connectionId?: string;
  sourceNodeId?: string;
  audioFile?: File;
  audioUrlExpiresAt?: number;
}

export type PendingTaskProvider =
  | 'happywan'
  | 'sd25'
  | 'veo3'
  | 'grok'
  | 'minmax_h3'
  | 'minimax'
  | 'kling'
  | 'vidu'
  | 'seedance'
  | 'alibailian'
  | 'generic_video'
  | 'banana_edit';

export interface PendingGenerationTask {
  taskId: string;
  provider: PendingTaskProvider;
  kind: 'VIDEO' | 'IMAGE';
  modelName: string;
  modelId?: string;
  label?: string;
  baseUrl: string;
  queryUrl: string;
  downloadUrl?: string;
  downloadEndpoint?: string;
  createdAt: number;
  maxDurationMs?: number;
}

export interface NodeData {
  id: string;
  type: NodeType;
  x: number;
  y: number;
  width: number;
  height: number;
  title: string;
  
  // State
  prompt?: string;
  imageSrc?: string; // Display image (capped for canvas performance)
  originalImageSrc?: string; // Original image source (for maximize/download/upload input)
  videoSrc?: string; // Result (Active Selection)
  audioSrc?: string; // Cached public audio URL used by downstream video models
  audioFile?: File; // Original local file, persisted in IndexedDB and uploaded only when generating
  audioFileName?: string;
  audioWaveform?: number[]; // Peak heights sampled from the real audio data
  audioUrlExpiresAt?: number;
  audioAssetId?: string;
  audioUploadError?: string;
  isUploadingAudio?: boolean;
  outputArtifacts?: string[]; // Display history/Batch results
  outputOriginalArtifacts?: string[]; // Original history/Batch results
  isLoading?: boolean;
  pendingTask?: PendingGenerationTask;
  isStackOpen?: boolean; // UI State for expanded gallery
  
  // Configs
  aspectRatio?: string;
  resolution?: string;
  quality?: string; // Provider-specific quality/depth (e.g. GPT Image 2 low/medium/high)
  size?: string; // Provider-specific request size (e.g. Grok 720P / 1080P)
  duration?: string; // Video duration (5s, 10s, 15s)
  count?: number;
  model?: string;
  promptOptimize?: boolean; // Prompt Extension/Optimization switch
  
  // Creative Desc specific
  optimizedPrompt?: string;

  // UI State
  activeToolbarItem?: string;
  inputPortY?: number;
  outputPortY?: number;
  
  // Group Styling
  color?: string;
}

export interface Connection {
  id: string;
  sourceId: string;
  targetId: string;
}

export interface CanvasTransform {
  x: number;
  y: number;
  k: number; // Scale
}

export type DragMode = 'NONE' | 'PAN' | 'DRAG_NODE' | 'SELECT' | 'CONNECT' | 'RESIZE_NODE';

export interface Point {
  x: number;
  y: number;
}

export interface ProjectMeta {
  id: string;
  name: string;
  description?: string;
  createdAt: number;
  updatedAt: number;
  pinned?: boolean;
  nodeCount: number;
  imageCount: number;
  videoCount: number;
  audioCount: number;
  coverThumb?: string;
  coverType?: 'image' | 'video';
  coverCustom?: boolean;
}
