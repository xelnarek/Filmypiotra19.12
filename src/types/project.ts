export const CURRENT_PROJECT_SCHEMA_VERSION = 4;

export type MediaType = 'video' | 'image' | 'audio';
export type AspectRatioMode = '16:9' | '9:16' | '1:1' | '4:3';
export type FitMode = 'fit' | 'fill' | 'blur';
export type TransitionType = 'cut' | 'fade' | 'dissolve' | 'dip_black' | 'dip_white' | 'light_leak';
export type ClipCategory = 'opening' | 'main' | 'broll' | 'action' | 'climax' | 'ending' | 'unassigned';
export type SubtitleStyle =
  | 'standard'
  | 'cinematic'
  | 'karaoke'
  | 'minimal'
  | 'tiktok_bounce'
  | 'reel_glow'
  | 'youtube_block';
export type LetterboxMode = 'none' | '2.39:1' | '1.85:1';
export type ExportResolution = '720p' | '1080p' | '4k' | 'vertical_1080p';
export type ExportQuality = 'standard' | 'high' | 'maximum';

export type ColorGradePreset =
  | 'none'
  | 'cinematic_warm'
  | 'teal_orange'
  | 'beauty_glow'
  | 'nordic_frost'
  | 'vintage_35mm'
  | 'moody_noir'
  | 'vibrant_pop';

export interface ColorAdjustments {
  brightness: number; // 50..150 (100 neutral)
  contrast: number;   // 50..160 (100 neutral)
  saturation: number; // 0..200 (100 neutral)
  warmth: number;     // -50..50 (0 neutral)
  vignette: number;   // 0..100 (0 neutral)
  glow: number;       // 0..100 (0 neutral)
}

export interface MediaClip {
  id: string;
  name: string;
  type: MediaType;
  mimeType?: string;
  duration: number;
  width: number;
  height: number;
  aspectRatio: AspectRatioMode;
  orientation: 'landscape' | 'portrait' | 'square';
  fps: number;
  size: number;
  /** Original source file modification time, used to skip exact repeated imports. */
  fileLastModified?: number;
  category: ClipCategory;
  status: 'used' | 'unused';
  usageCount: number;
  isFavorite: boolean;
  tags: string[];
  thumbnailUrl: string;
  objectUrl: string;
  hasAudio: boolean;
  createdAt: string;
  capturedAt?: string;
  driveFileId?: string;
  file?: File;
  isSample?: boolean;
}

export type TitleEntranceStyle =
  | 'none'
  | 'fade_in'
  | 'slide_up'
  | 'typewriter'
  | 'pop_scale'
  | 'zoom_fade';

export type CardTemplateStyle =
  | 'minimal'
  | 'cinema_bar'
  | 'neon_burst'
  | 'editorial_card'
  | 'tiktok_hook'
  | 'glass_badge'
  | 'split_accent';

export interface CardOverlay {
  enabled: boolean;
  text: string;
  subtitle?: string;
  duration: number;
  backgroundColor?: string;
  accentColor?: string;
  animation?: TitleEntranceStyle;
  templateStyle?: CardTemplateStyle;
}

export type OverlayKind = 'pip' | 'broll' | 'lower_third' | 'sticker';
export type OverlayAnimation = 'none' | 'fade' | 'slide_up' | 'slide_left' | 'pop';
export type LowerThirdVariant = 'modern_bar' | 'glass_pill' | 'editorial_tag';

export interface OverlayItem {
  id: string;
  kind: OverlayKind;
  name: string;
  clipId?: string;
  timelineStart: number;
  duration: number;
  sourceStart?: number;
  x: number; // 0..1 normalized horizontal center
  y: number; // 0..1 normalized vertical center
  widthPct: number; // 0.1..1.0 normalized width relative to canvas
  opacity: number; // 0.1..1.0
  borderRadius: number; // 0..32 px
  borderColor?: string;
  muted?: boolean;
  volume?: number;
  animation: OverlayAnimation;
  titleText?: string;
  subtitleText?: string;
  accentColor?: string;
  lowerThirdVariant?: LowerThirdVariant;
  stickerId?: string;
  stickerLabel?: string;
}

export type KenBurnsPreset = 'none' | 'zoom_in' | 'zoom_out' | 'pan_left' | 'pan_right';

export interface TimelineItem {
  id: string;
  clipId: string;
  trackId: string;
  sourceStart: number;
  sourceEnd: number;
  timelineStart: number;
  duration: number;
  speed: number;
  volume: number;
  muted: boolean;
  fitMode: FitMode;
  scale: number;
  panX?: number;
  panY?: number;
  kenBurns?: KenBurnsPreset;
  rotation: 0 | 90 | 180 | 270;
  transitionIn: TransitionType;
  transitionOut: TransitionType;
  transitionDuration: number;
  colorAdjustments?: Partial<ColorAdjustments>;
  titleCard?: CardOverlay;
  outroCard?: CardOverlay;
}

export interface AudioTrackItem {
  id: string;
  name: string;
  trackType: 'music' | 'voiceover' | 'sfx';
  objectUrl: string;
  duration: number;
  sourceDuration?: number;
  /** Optional link to an audio asset in the media library for reliable restore and cleanup. */
  mediaClipId?: string;
  /** Built-in SFX preset ID for deterministic offline re-synthesis. */
  sfxId?: string;
  timelineStart: number;
  volume: number;
  fadeIn: number;
  fadeOut: number;
  muted: boolean;
  duckingDisabled?: boolean;
  solo?: boolean;
  bpm?: number;
  file?: File;
}

export interface SubtitleWordTimestamp {
  text: string;
  startSec: number;
  endSec: number;
}

export type SubtitleEngineMode = 'local_webgpu' | 'local_cpu' | 'gemini_cloud';

export interface TextLayer {
  id: string;
  text: string;
  style: SubtitleStyle;
  animation?: TitleEntranceStyle;
  timelineStart: number;
  duration: number;
  positionY: number; // 0.1..0.92
  fontSize: number;
  color: string;
  backgroundColor: string;
  words?: SubtitleWordTimestamp[];
}

export interface ProjectSequence {
  id: string;
  name: string;
  aspectRatio: AspectRatioMode;
  targetResolution: ExportResolution;
  targetFps: 24 | 30 | 60;
  timelineItems: TimelineItem[];
  overlayItems?: OverlayItem[];
  audioTracks: AudioTrackItem[];
  textLayers: TextLayer[];
  createdAt: string;
  updatedAt: string;
}

export interface ProjectSettings {
  aspectRatio: AspectRatioMode;
  targetResolution: ExportResolution;
  targetFps: 24 | 30 | 60;
  fitMode: FitMode;
  colorPreset: ColorGradePreset;
  colorGrade: ColorAdjustments;
  letterbox: LetterboxMode;
  audioDucking: boolean;
  duckingIntensity: number; // 0..100
  duckUnderVideoSpeech?: boolean;
  videoTrackVolume?: number; // 0..1.5
  masterVolume: number;     // 0..1, export mix
  previewVolume: number;    // 0..1, editor monitoring only
  watermarkText: string;
}

export interface ProjectState {
  projectSchemaVersion: number;
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  settings: ProjectSettings;
  mediaLibrary: MediaClip[];
  timelineItems: TimelineItem[];
  overlayItems?: OverlayItem[];
  audioTracks: AudioTrackItem[];
  textLayers: TextLayer[];
  sequences: ProjectSequence[];
  activeSequenceId: string;
  driveFolderId?: string;
}

export interface ProjectTemplate {
  id: string;
  title: string;
  subtitle: string;
  aspectRatio: AspectRatioMode;
  resolution: ExportResolution;
  fps: 24 | 30 | 60;
  colorPreset: ColorGradePreset;
  letterbox: LetterboxMode;
  clipDurationSec: number;
  transition: TransitionType;
  introTitle: string;
  introSubtitle: string;
  outroTitle: string;
}

export interface ExportHistoryItem {
  id: string;
  fileName: string;
  resolutionLabel: string;
  aspectRatio: AspectRatioMode;
  fps: number;
  durationSec: number;
  sizeBytes: number;
  createdAt: string;
  blobUrl: string;
  mimeType: string;
  driveWebViewLink?: string;
  blob?: Blob;
}

export interface CloudProjectSummary {
  id: string;
  ownerId: string;
  name: string;
  activeSequenceId: string;
  clipCount: number;
  totalDurationSec: number;
  aspectRatio: AspectRatioMode;
  updatedAt: string;
}

export interface CloudExportRecord {
  id: string;
  ownerId: string;
  projectId: string;
  fileName: string;
  resolutionLabel: string;
  aspectRatio: AspectRatioMode;
  fps: number;
  durationSec: number;
  sizeBytes: number;
  mimeType: string;
  driveWebViewLink?: string;
  createdAt: string;
}
