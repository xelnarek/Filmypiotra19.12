import { Muxer, ArrayBufferTarget } from 'mp4-muxer';
import type { ExportQuality, ExportResolution, ProjectState } from '../types/project';
import {
  computeColorFilterCss,
  computeItemFrameTransform,
  computeKaraokeWordIndexForLayer,
  computeTransitionVisual,
  getAudioTrackDuckFactor,
  getSoloAudioTrackIds,
  getResolutionDimensions,
  getSubtitleStylePalette,
  getTotalTimelineDuration,
  isWordSyncedSubtitleStyle
} from './timelineEngine';
import { getOrCreateSfxWavUrl } from './sfxLibrary';
import { computeSubtitleAnimationState } from './overlayTemplates';
import { drawAnimatedCardOnCanvas, drawOverlayItemOnCanvas } from './overlayRenderer';

export type ExportEnginePreference = 'auto' | 'webcodecs_offline' | 'mediarecorder_realtime';

export interface RenderExportOptions {
  resolution: ExportResolution;
  fps: 24 | 30 | 60;
  quality: ExportQuality;
  includeSubtitles: boolean;
  includeLetterbox: boolean;
  enginePreference?: ExportEnginePreference;
  onProgress: (pct: number, statusLabel: string) => void;
  signal?: AbortSignal;
}

export interface RenderExportResult {
  blob: Blob;
  blobUrl: string;
  mimeType: string;
  fileExtension: string;
  durationSec: number;
  width: number;
  height: number;
  warnings: string[];
  engineUsed?: 'webcodecs' | 'mediarecorder';
}

export function isWebCodecsEnvironmentAvailable(): boolean {
  return (
    typeof VideoEncoder !== 'undefined' &&
    typeof VideoFrame !== 'undefined' &&
    typeof AudioEncoder !== 'undefined' &&
    typeof AudioData !== 'undefined' &&
    typeof OfflineAudioContext !== 'undefined'
  );
}

/**
 * Selects ordered H.264 AVC codec strings appropriate for target dimensions & framerate.
 */
export function pickH264CodecCandidates(width: number, height: number, fps: number): string[] {
  const macroblocks = Math.ceil(width / 16) * Math.ceil(height / 16);
  const mbps = macroblocks * fps;
  if (mbps > 522_240 || Math.max(width, height) > 2048) {
    // 4K UHD (Level 5.1 / 5.2)
    return ['avc1.640033', 'avc1.4D0033', 'avc1.640034', 'avc1.42E033'];
  }
  if (mbps > 245_760 || Math.max(width, height) > 1280 || fps > 30) {
    // 1080p60 / 1080p30 (Level 4.2 / 4.0)
    return ['avc1.64002A', 'avc1.4D002A', 'avc1.42E02A', 'avc1.640028', 'avc1.4D0028'];
  }
  // 720p30 (Level 3.1 / 4.0)
  return ['avc1.4D001F', 'avc1.42E01F', 'avc1.64001F', 'avc1.640028'];
}

/** Returns the frame interval used by the real-time canvas renderer. */
export function getRenderFrameIntervalMs(fps: RenderExportOptions['fps']): number {
  return 1000 / fps;
}

/**
 * Computes next simulation time cleanly, locking to WebAudio sample clock when audio is active
 * and bounding step jumps when running purely visual rendering.
 */
export function computeNextRenderTime(params: {
  hasMixedAudio: boolean;
  audioElapsedSec: number;
  currentSimTime: number;
  rawStepSec: number;
  frameIntervalMs: number;
  totalDuration: number;
}): number {
  const {
    hasMixedAudio,
    audioElapsedSec,
    currentSimTime,
    rawStepSec,
    frameIntervalMs,
    totalDuration
  } = params;
  if (totalDuration <= 0) return 0;
  if (hasMixedAudio) {
    return Math.max(currentSimTime, Math.min(totalDuration, audioElapsedSec));
  }
  const maxStepSec = Math.max(frameIntervalMs / 1000, 0.25);
  return Math.min(totalDuration, currentSimTime + Math.min(Math.max(0, rawStepSec), maxStepSec));
}

function wrapCanvasTextByWidth(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidthPx: number
): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (!current || ctx.measureText(candidate).width <= maxWidthPx) {
      current = candidate;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines;
}

function loadImage(src: string, signal?: AbortSignal): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    let settled = false;
    const finish = (result: HTMLImageElement | null) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeout);
      signal?.removeEventListener('abort', handleAbort);
      img.onload = null;
      img.onerror = null;
      if (!result) img.src = '';
      resolve(result);
    };
    const handleAbort = () => finish(null);
    const timeout = window.setTimeout(() => finish(null), 20_000);
    if (signal?.aborted) {
      finish(null);
      return;
    }
    signal?.addEventListener('abort', handleAbort, { once: true });
    img.crossOrigin = 'anonymous';
    img.onload = () => finish(img);
    img.onerror = () => finish(null);
    img.src = src;
  });
}

function loadVideo(src: string, signal?: AbortSignal): Promise<HTMLVideoElement | null> {
  return new Promise((resolve) => {
    const video = document.createElement('video');
    let settled = false;
    const finish = (loaded: boolean) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeout);
      signal?.removeEventListener('abort', handleAbort);
      video.onloadeddata = null;
      video.onerror = null;
      if (!loaded) {
        try {
          video.pause();
          video.removeAttribute('src');
          video.load();
        } catch {}
      }
      resolve(loaded ? video : null);
    };
    const handleAbort = () => finish(false);
    const timeout = window.setTimeout(() => finish(video.readyState >= 2), 20_000);
    if (signal?.aborted) {
      finish(false);
      return;
    }
    signal?.addEventListener('abort', handleAbort, { once: true });
    video.crossOrigin = 'anonymous';
    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';
    video.onloadeddata = () => finish(video.readyState >= 2);
    video.onerror = () => finish(false);
    video.src = src;
    video.load();
  });
}

async function seekVideo(
  video: HTMLVideoElement,
  targetSec: number,
  timeoutMs = 600,
  toleranceSec = 0.04
): Promise<void> {
  if (!Number.isFinite(targetSec)) return;
  const clamped = Math.max(
    0,
    Number.isFinite(video.duration) && video.duration > 0 ? Math.min(video.duration - 0.02, targetSec) : targetSec
  );
  if (Math.abs(video.currentTime - clamped) <= toleranceSec) return;
  await new Promise<void>((res) => {
    let doneFlag = false;
    const done = () => {
      if (doneFlag) return;
      doneFlag = true;
      clearTimeout(timer);
      res();
    };
    const timer = setTimeout(done, timeoutMs);
    video.addEventListener('seeked', done, { once: true });
    try {
      video.currentTime = clamped;
    } catch {
      done();
    }
  });
}

export function detectPreferredExportFormat(withAudio = true): { mimeType: string; ext: string; label: string } {
  if (typeof MediaRecorder === 'undefined') {
    return { mimeType: 'video/mp4', ext: 'mp4', label: 'MP4' };
  }
  const candidates = withAudio
    ? [
        { mimeType: 'video/mp4;codecs=avc1.42E01E,mp4a.40.2', ext: 'mp4', label: 'MP4 (H.264 / AAC)' },
        { mimeType: 'video/mp4', ext: 'mp4', label: 'MP4' },
        { mimeType: 'video/webm;codecs=vp9,opus', ext: 'webm', label: 'WebM (VP9 / Opus)' },
        { mimeType: 'video/webm;codecs=vp8,opus', ext: 'webm', label: 'WebM (VP8 / Opus)' },
        { mimeType: 'video/webm', ext: 'webm', label: 'WebM' }
      ]
    : [
        { mimeType: 'video/mp4;codecs=avc1.42E01E', ext: 'mp4', label: 'MP4 (H.264)' },
        { mimeType: 'video/mp4', ext: 'mp4', label: 'MP4' },
        { mimeType: 'video/webm;codecs=vp9', ext: 'webm', label: 'WebM (VP9)' },
        { mimeType: 'video/webm;codecs=vp8', ext: 'webm', label: 'WebM (VP8)' },
        { mimeType: 'video/webm', ext: 'webm', label: 'WebM' }
      ];
  for (const c of candidates) {
    if (MediaRecorder.isTypeSupported(c.mimeType)) return c;
  }
  return { mimeType: 'video/webm', ext: 'webm', label: 'WebM' };
}

function pickSupportedMimeType(withAudio: boolean): { mimeType: string; ext: string } {
  const best = detectPreferredExportFormat(withAudio);
  return { mimeType: best.mimeType, ext: best.ext };
}

/**
 * Renders the complete timeline (video clips with native audio + images with subtle motion +
 * transitions + color grading + multi-line Polish subtitles + music/voiceover tracks)
 * onto a Canvas2D stream and mixes audio via WebAudio into a downloadable video file.
 */
export async function renderProjectToVideo(
  project: ProjectState,
  options: RenderExportOptions
): Promise<RenderExportResult> {
  const sortedItems = [...project.timelineItems].sort((a, b) => a.timelineStart - b.timelineStart);
  const totalDuration = getTotalTimelineDuration(sortedItems);

  if (sortedItems.length === 0 || totalDuration <= 0) {
    throw new Error('Oś czasu jest pusta. Dodaj przynajmniej jedno ujęcie przed eksportem.');
  }
  if (options.signal?.aborted) throw new Error('Eksport został anulowany.');

  const enginePref: ExportEnginePreference = options.enginePreference ?? 'auto';
  const canTryWebCodecs =
    enginePref !== 'mediarecorder_realtime' && isWebCodecsEnvironmentAvailable();

  if (!canTryWebCodecs) {
    if (typeof MediaRecorder === 'undefined') {
      throw new Error('Ta przeglądarka nie obsługuje nagrywania wideo. Otwórz Kapi-Studio w aktualnym Chrome, Edge lub Safari.');
    }
    if (typeof HTMLCanvasElement === 'undefined' || typeof HTMLCanvasElement.prototype.captureStream !== 'function') {
      throw new Error('Ta przeglądarka nie udostępnia strumienia obrazu Canvas potrzebnego do eksportu.');
    }
    if (typeof MediaStream === 'undefined') {
      throw new Error('Ta przeglądarka nie obsługuje strumieni multimedialnych wymaganych przez eksport.');
    }
  }

  const rawDims = getResolutionDimensions(options.resolution, project.settings.aspectRatio);
  const maxDim = options.resolution === '4k' ? 3840 : options.resolution === '720p' ? 1280 : 1920;
  const scaleFactor = Math.min(1, maxDim / Math.max(rawDims.width, rawDims.height));
  const width = Math.max(360, Math.round((rawDims.width * scaleFactor) / 2) * 2);
  const height = Math.max(360, Math.round((rawDims.height * scaleFactor) / 2) * 2);

  options.onProgress(4, 'Ładowanie czcionek, materiałów wideo i zdjęć...');

  // Wait briefly for web fonts so Polish diacritics render identically to live preview
  if (typeof document !== 'undefined' && document.fonts?.ready) {
    await Promise.race([
      document.fonts.ready.catch(() => undefined),
      new Promise<void>((r) => setTimeout(r, 1200))
    ]);
  }

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  canvas.style.cssText =
    'position:fixed;left:-9999px;top:0;width:2px;height:2px;pointer-events:none;opacity:0.01;z-index:-1;';
  canvas.setAttribute('aria-hidden', 'true');
  document.body?.appendChild(canvas);
  const ctx =
    canvas.getContext('2d', { alpha: false, desynchronized: true }) || canvas.getContext('2d');
  if (!ctx) {
    canvas.remove();
    throw new Error('Nie można zainicjalizować kontekstu Canvas 2D.');
  }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  const blurCanvas = document.createElement('canvas');
  blurCanvas.width = width >= height ? 160 : Math.max(90, Math.round((160 * width) / height));
  blurCanvas.height = height > width ? 160 : Math.max(90, Math.round((160 * height) / width));
  const blurCtx = blurCanvas.getContext('2d', { alpha: false });
  if (blurCtx) {
    blurCtx.imageSmoothingEnabled = true;
  }

  let cachedVignetteGradient: CanvasGradient | null = null;
  if (project.settings.colorGrade.vignette > 0) {
    const vAlpha = (project.settings.colorGrade.vignette / 100) * 0.78;
    const grad = ctx.createRadialGradient(
      width / 2,
      height / 2,
      Math.min(width, height) * 0.28,
      width / 2,
      height / 2,
      Math.max(width, height) * 0.72
    );
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(1, `rgba(0,0,0,${vAlpha.toFixed(3)})`);
    cachedVignetteGradient = grad;
  }

  type WakeLockHandle = { release: () => Promise<void> };
  let wakeLock: WakeLockHandle | null = null;
  const navWithWake = typeof navigator !== 'undefined'
    ? (navigator as Navigator & { wakeLock?: { request: (type: 'screen') => Promise<WakeLockHandle> } })
    : undefined;

  const overlayItems = [...(project.overlayItems || [])].sort(
    (a, b) => a.timelineStart - b.timelineStart
  );
  const clipMap = new Map(project.mediaLibrary.map((clip) => [clip.id, clip]));
  const imageCache = new Map<string, HTMLImageElement>();
  const videoCache = new Map<string, HTMLVideoElement>();
  const overlayVideoCache = new Map<string, HTMLVideoElement>();
  const failedSources = new Set<string>();

  const releaseCachedVideos = () => {
    videoCache.forEach((video) => {
      try {
        video.pause();
        video.removeAttribute('src');
        video.load();
      } catch {}
    });
    overlayVideoCache.forEach((video) => {
      try {
        video.pause();
        video.removeAttribute('src');
        video.load();
      } catch {}
    });
    videoCache.clear();
    overlayVideoCache.clear();
    imageCache.clear();
  };

  const throwIfPreflightAborted = () => {
    if (!options.signal?.aborted) return;
    releaseCachedVideos();
    canvas.remove();
    throw new Error('Eksport został anulowany.');
  };

  const uniqueClipsToLoad = new Map<string, NonNullable<ReturnType<typeof clipMap.get>>>();
  for (const item of sortedItems) {
    throwIfPreflightAborted();
    const clip = clipMap.get(item.clipId);
    if (!clip) {
      failedSources.add(`Brak materiału o identyfikatorze ${item.clipId}`);
      continue;
    }
    if (clip.type === 'image' || clip.type === 'video') {
      uniqueClipsToLoad.set(clip.id, clip);
    }
  }
  for (const ov of overlayItems) {
    if (!ov.clipId) continue;
    const clip = clipMap.get(ov.clipId);
    if (!clip) {
      failedSources.add(`Brak nakładki: ${ov.name}`);
      continue;
    }
    if (clip.type === 'image') {
      uniqueClipsToLoad.set(clip.id, clip);
    }
  }

  const clipLoadList = Array.from(uniqueClipsToLoad.values());
  for (let i = 0; i < clipLoadList.length; i += 4) {
    throwIfPreflightAborted();
    const batch = clipLoadList.slice(i, i + 4);
    await Promise.all(
      batch.map(async (clip) => {
        const src = clip.type === 'video' ? clip.objectUrl : clip.objectUrl || clip.thumbnailUrl;
        if (!src) {
          failedSources.add(clip.name);
          return;
        }
        if (clip.type === 'image') {
          const img = await loadImage(src, options.signal);
          if (img) imageCache.set(clip.id, img);
          else failedSources.add(clip.name);
        } else {
          const vid = await loadVideo(src, options.signal);
          if (vid) videoCache.set(clip.id, vid);
          else failedSources.add(clip.name);
        }
      })
    );
    throwIfPreflightAborted();
  }

  // Dedicated video elements per V2 video overlay so V2 seeks/playback never collide with V1
  const videoOverlays = overlayItems.filter((ov) => {
    if (!ov.clipId) return false;
    return clipMap.get(ov.clipId)?.type === 'video';
  });
  for (let i = 0; i < videoOverlays.length; i += 4) {
    throwIfPreflightAborted();
    const batch = videoOverlays.slice(i, i + 4);
    await Promise.all(
      batch.map(async (ov) => {
        const clip = ov.clipId ? clipMap.get(ov.clipId) : undefined;
        if (!clip?.objectUrl) {
          failedSources.add(ov.name);
          return;
        }
        const vid = await loadVideo(clip.objectUrl, options.signal);
        if (vid) overlayVideoCache.set(ov.id, vid);
        else failedSources.add(clip.name);
      })
    );
    throwIfPreflightAborted();
  }

  if (failedSources.size > 0) {
    releaseCachedVideos();
    canvas.remove();
    const names = Array.from(failedSources).slice(0, 4).join(', ');
    const remaining = failedSources.size > 4 ? ` i ${failedSources.size - 4} kolejnych` : '';
    throw new Error(
      `Nie można odczytać materiałów potrzebnych do eksportu: ${names}${remaining}. Sprawdź pliki w Bibliotece i przywróć brakujące źródła.`
    );
  }

  const resolvedAudioTracks = project.audioTracks.map((track) =>
    track.sfxId && !track.objectUrl
      ? { ...track, objectUrl: getOrCreateSfxWavUrl(track.sfxId) }
      : track
  );

  const missingAudioTracks = resolvedAudioTracks.filter(
    (track) => !track.muted && track.duration > 0 && !track.objectUrl
  );
  if (missingAudioTracks.length > 0) {
    releaseCachedVideos();
    canvas.remove();
    const names = missingAudioTracks.slice(0, 3).map((track) => track.name).join(', ');
    throw new Error(
      `Nie można odczytać ścieżek audio: ${names}. Przywróć pliki audio w Bibliotece lub wczytaj projekt ponownie z Dysku Google.`
    );
  }

  if (options.signal?.aborted) {
    releaseCachedVideos();
    canvas.remove();
    throw new Error('Eksport został anulowany.');
  }

  const soloAudioTrackIds = getSoloAudioTrackIds(resolvedAudioTracks);
  const hasSoloAudioTracks = soloAudioTrackIds.size > 0;
  const activeVideoItemsWithAudio = hasSoloAudioTracks
    ? []
    : sortedItems.filter((item) => {
        if (item.muted) return false;
        const clip = clipMap.get(item.clipId);
        return Boolean(clip && clip.type === 'video' && clip.hasAudio && clip.objectUrl);
      });
  const activeOverlayVideosWithAudio = hasSoloAudioTracks
    ? []
    : videoOverlays.filter((ov) => {
        if (ov.muted) return false;
        const clip = ov.clipId ? clipMap.get(ov.clipId) : undefined;
        return Boolean(clip && clip.type === 'video' && clip.hasAudio && clip.objectUrl);
      });
  const activeAudioTracks = resolvedAudioTracks.filter(
    (track) =>
      !track.muted &&
      track.duration > 0 &&
      (!hasSoloAudioTracks || soloAudioTrackIds.has(track.id))
  );
  const audioDecodeFailures: string[] = [];
  const audioDecodeWarnings: string[] = [];
  const shouldMixAudio =
    activeVideoItemsWithAudio.length > 0 ||
    activeOverlayVideosWithAudio.length > 0 ||
    activeAudioTracks.length > 0;

  if (shouldMixAudio && typeof AudioContext === 'undefined') {
    releaseCachedVideos();
    canvas.remove();
    throw new Error('Ta przeglądarka nie obsługuje miksowania audio wymaganego przez ten projekt.');
  }

  const renderFps = options.fps;
  const bitrateMap: Record<ExportQuality, number> = {
    standard: 5_000_000,
    high: 10_000_000,
    maximum: 20_000_000
  };
  const pixelScale = Math.max(1, (width * height) / (1920 * 1080));
  const videoBitrate = Math.min(50_000_000, Math.round(bitrateMap[options.quality] * Math.min(3, pixelScale)));

  // Decode all audio buffers cleanly upfront so both WebCodecs (OfflineAudioContext)
  // and MediaRecorder (real-time WebAudio) share identical decoding & validation.
  const decodedAudioCache = new Map<string, AudioBuffer | null>();
  let hasDecodableAudioSources = false;

  if (shouldMixAudio) {
    if (typeof AudioContext === 'undefined' && typeof OfflineAudioContext === 'undefined') {
      releaseCachedVideos();
      canvas.remove();
      throw new Error('Ta przeglądarka nie obsługuje miksowania audio wymaganego przez ten projekt.');
    }
    options.onProgress(8, 'Dekodowanie dźwięku z filmów i ścieżek audio...');
    const decodeCtx = typeof AudioContext !== 'undefined'
      ? new AudioContext()
      : new OfflineAudioContext(2, 48_000, 48_000);
    try {
      const decodeUrl = async (url: string): Promise<AudioBuffer | null> => {
        if (decodedAudioCache.has(url)) return decodedAudioCache.get(url) || null;
        try {
          const resp = await fetch(url, { signal: options.signal });
          if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
          const arrBuf = await resp.arrayBuffer();
          if (options.signal?.aborted) throw new Error('EXPORT_ABORTED');
          const audioBuf = await decodeCtx.decodeAudioData(arrBuf);
          if (options.signal?.aborted) throw new Error('EXPORT_ABORTED');
          decodedAudioCache.set(url, audioBuf);
          return audioBuf;
        } catch (error) {
          if (options.signal?.aborted || (error instanceof Error && error.message === 'EXPORT_ABORTED')) {
            throw new Error('Eksport został anulowany.');
          }
          decodedAudioCache.set(url, null);
          return null;
        }
      };

      for (const item of activeVideoItemsWithAudio) {
        const clip = clipMap.get(item.clipId);
        if (clip?.objectUrl) {
          const buffer = await decodeUrl(clip.objectUrl);
          if (!buffer) {
            audioDecodeWarnings.push(
              `Wbudowany dźwięk filmu „${clip.name}” nie został zdekodowany. Jeśli plik zawiera dźwięk, jego kodek może być nieobsługiwany; w przeciwnym razie film jest po prostu niemy.`
            );
          } else {
            hasDecodableAudioSources = true;
          }
        }
      }
      for (const ov of activeOverlayVideosWithAudio) {
        const clip = ov.clipId ? clipMap.get(ov.clipId) : undefined;
        if (clip?.objectUrl) {
          const buffer = await decodeUrl(clip.objectUrl);
          if (!buffer) {
            audioDecodeWarnings.push(
              `Dźwięk nakładki „${clip.name}” nie został zdekodowany. Jeśli plik zawiera dźwięk, jego kodek może być nieobsługiwany.`
            );
          } else {
            hasDecodableAudioSources = true;
          }
        }
      }
      for (const track of activeAudioTracks) {
        const buffer = await decodeUrl(track.objectUrl);
        if (!buffer) audioDecodeFailures.push(track.name);
        else hasDecodableAudioSources = true;
      }
    } finally {
      if ('close' in decodeCtx && typeof decodeCtx.close === 'function') {
        await decodeCtx.close().catch(() => {});
      }
    }
  }

  if (audioDecodeFailures.length > 0) {
    releaseCachedVideos();
    imageCache.clear();
    canvas.remove();
    const names = Array.from(new Set(audioDecodeFailures)).slice(0, 3).join(', ');
    throw new Error(`Nie udało się odczytać dźwięku z: ${names}. Sprawdź kodek pliku audio/wideo i spróbuj ponownie.`);
  }

  const scheduleAudioGraphIntoContext = (
    targetCtx: BaseAudioContext,
    destinationNode: AudioNode,
    baseStartTime: number,
    outSources?: AudioBufferSourceNode[]
  ): boolean => {
    let anyScheduled = false;
    const masterGain = targetCtx.createGain();
    masterGain.gain.value = Math.max(0, Math.min(1.5, project.settings.masterVolume ?? 0.9));
    masterGain.connect(destinationNode);

    for (const item of activeVideoItemsWithAudio) {
      const clip = clipMap.get(item.clipId);
      if (!clip?.objectUrl) continue;
      const audioBuf = decodedAudioCache.get(clip.objectUrl) || null;
      if (!audioBuf) continue;

      const speed = Math.max(0.25, Math.min(4, item.speed || 1));
      const startOffset = Math.max(0, Math.min(audioBuf.duration - 0.05, item.sourceStart));
      const maxSpan = Math.min(audioBuf.duration - startOffset, item.duration * speed);
      if (maxSpan <= 0.05) continue;

      anyScheduled = true;
      try {
        const srcNode = targetCtx.createBufferSource();
        srcNode.buffer = audioBuf;
        srcNode.playbackRate.value = speed;
        const clipGain = targetCtx.createGain();
        clipGain.gain.value = Math.max(0, Math.min(1.5, item.volume ?? 1));
        srcNode.connect(clipGain);
        clipGain.connect(masterGain);
        srcNode.start(baseStartTime + item.timelineStart, startOffset, maxSpan);
        outSources?.push(srcNode);
      } catch {}
    }

    for (const ov of activeOverlayVideosWithAudio) {
      const clip = ov.clipId ? clipMap.get(ov.clipId) : undefined;
      if (!clip?.objectUrl) continue;
      const audioBuf = decodedAudioCache.get(clip.objectUrl) || null;
      if (!audioBuf) continue;

      const startOffset = Math.max(0, Math.min(audioBuf.duration - 0.05, ov.sourceStart || 0));
      const maxSpan = Math.min(
        audioBuf.duration - startOffset,
        ov.duration,
        Math.max(0, totalDuration - ov.timelineStart)
      );
      if (maxSpan <= 0.05) continue;

      anyScheduled = true;
      try {
        const srcNode = targetCtx.createBufferSource();
        srcNode.buffer = audioBuf;
        const ovGain = targetCtx.createGain();
        ovGain.gain.value = Math.max(0, Math.min(1.5, ov.volume ?? 0.8));
        srcNode.connect(ovGain);
        ovGain.connect(masterGain);
        srcNode.start(baseStartTime + Math.max(0, ov.timelineStart), startOffset, maxSpan);
        outSources?.push(srcNode);
      } catch {}
    }

    const voiceovers = activeAudioTracks.filter((t) => t.trackType === 'voiceover');
    for (const track of activeAudioTracks) {
      const audioBuf = decodedAudioCache.get(track.objectUrl) || null;
      if (!audioBuf) continue;

      const baseVol = Math.max(0, Math.min(1.5, track.volume ?? 0.85));
      const trackPlayDur = Math.min(
        audioBuf.duration,
        Math.max(0.1, track.duration),
        Math.max(0.1, totalDuration - track.timelineStart)
      );
      if (trackPlayDur <= 0.05) continue;

      anyScheduled = true;
      try {
        const srcNode = targetCtx.createBufferSource();
        srcNode.buffer = audioBuf;

        const trackGain = targetCtx.createGain();
        const startAt = baseStartTime + Math.max(0, track.timelineStart);
        trackGain.gain.setValueAtTime(baseVol, startAt);

        const fadeInDuration = track.fadeIn > 0.05 ? Math.min(track.fadeIn, trackPlayDur * 0.4) : 0;
        const fadeOutDuration = track.fadeOut > 0.05 ? Math.min(track.fadeOut, trackPlayDur * 0.4) : 0;

        if (fadeInDuration > 0) {
          trackGain.gain.setValueAtTime(0.001, startAt);
          trackGain.gain.linearRampToValueAtTime(baseVol, startAt + fadeInDuration);
        }
        if (fadeOutDuration > 0) {
          const fadeStart = startAt + trackPlayDur - fadeOutDuration;
          trackGain.gain.setValueAtTime(baseVol, fadeStart);
          trackGain.gain.linearRampToValueAtTime(0.001, startAt + trackPlayDur);
        }

        const duckFactor = getAudioTrackDuckFactor(track, voiceovers.length > 0, project.settings);
        if (duckFactor < 1) {
          const duckVol = baseVol * duckFactor;
          for (const vo of voiceovers) {
            const voStart = baseStartTime + vo.timelineStart;
            const voEnd = voStart + vo.duration;
            trackGain.gain.setValueAtTime(baseVol, Math.max(startAt, voStart - 0.15));
            trackGain.gain.linearRampToValueAtTime(duckVol, voStart + 0.15);
            trackGain.gain.setValueAtTime(duckVol, Math.max(voStart + 0.15, voEnd - 0.15));
            trackGain.gain.linearRampToValueAtTime(baseVol, voEnd + 0.2);
          }
        }

        srcNode.connect(trackGain);
        trackGain.connect(masterGain);
        srcNode.start(startAt, 0, trackPlayDur);
        outSources?.push(srcNode);
      } catch {}
    }

    return anyScheduled;
  };

  let activePlayingVideoId: string | null = null;
  let lastPlayingClipItemId: string | null = null;
  const preWarmedItemIds = new Set<string>();

  const pauseActiveVideo = () => {
    if (activePlayingVideoId) {
      const prevVid = videoCache.get(activePlayingVideoId);
      if (prevVid && !prevVid.paused) {
        try {
          prevVid.pause();
        } catch {}
      }
      activePlayingVideoId = null;
    }
    overlayVideoCache.forEach((vid) => {
      if (!vid.paused) {
        try {
          vid.pause();
        } catch {}
      }
    });
  };

  const drawCardOverlay = (
    card: NonNullable<(typeof sortedItems)[number]['titleCard']>,
    elapsed: number
  ) => {
    drawAnimatedCardOnCanvas(ctx, card, elapsed, width, height);
  };

  const drawFrameAt = async (t: number, deterministicOffline = false) => {
    const safeT = Math.max(0, Math.min(totalDuration - 0.0005, t));
    ctx.save();
    ctx.fillStyle = '#090A0C';
    ctx.fillRect(0, 0, width, height);

    const activeIndex = sortedItems.findIndex(
      (i) => safeT >= i.timelineStart && safeT < i.timelineStart + i.duration
    );
    const activeItem = activeIndex >= 0 ? sortedItems[activeIndex] : sortedItems[sortedItems.length - 1];
    const resolvedIndex = activeIndex >= 0 ? activeIndex : sortedItems.length - 1;
    const clip = activeItem ? clipMap.get(activeItem.clipId) : undefined;

    if (!deterministicOffline) {
      const nextItem = sortedItems[resolvedIndex + 1];
      if (
        nextItem &&
        activeItem &&
        !preWarmedItemIds.has(nextItem.id) &&
        activeItem.timelineStart + activeItem.duration - safeT <= 0.45
      ) {
        const nextClip = clipMap.get(nextItem.clipId);
        if (nextClip && nextClip.type === 'video' && nextClip.id !== activeItem.clipId) {
          const nextVid = videoCache.get(nextClip.id);
          if (nextVid && nextVid.paused) {
            preWarmedItemIds.add(nextItem.id);
            void seekVideo(nextVid, nextItem.sourceStart, 350);
          }
        }
      }
    }

    if (activeItem && clip) {
      const itemOffset = Math.max(0, Math.min(activeItem.duration, safeT - activeItem.timelineStart));
      const itemProgress = Math.min(1, itemOffset / Math.max(0.1, activeItem.duration));
      const filterCss = computeColorFilterCss(project.settings.colorGrade, activeItem.colorAdjustments);

      let sourceEl: HTMLImageElement | HTMLVideoElement | undefined;
      let srcW = width;
      let srcH = height;

      if (clip.type === 'image') {
        pauseActiveVideo();
        lastPlayingClipItemId = null;
        const img = imageCache.get(clip.id);
        if (img) {
          sourceEl = img;
          srcW = img.naturalWidth || width;
          srcH = img.naturalHeight || height;
        }
      } else if (clip.type === 'video') {
        const vid = videoCache.get(clip.id);
        if (vid) {
          const speed = Math.max(0.25, Math.min(4, activeItem.speed || 1));
          const clipDurLimit = Number.isFinite(vid.duration) && vid.duration > 0 ? vid.duration - 0.03 : Infinity;
          const targetSourceTime = Math.min(clipDurLimit, activeItem.sourceStart + itemOffset * speed);
          const switchedItem = lastPlayingClipItemId !== activeItem.id;

          if (deterministicOffline) {
            if (!vid.paused) {
              try { vid.pause(); } catch {}
            }
            vid.muted = true;
            await seekVideo(vid, targetSourceTime, 650, 0.012);
          } else if (switchedItem) {
            pauseActiveVideo();
            lastPlayingClipItemId = activeItem.id;
            activePlayingVideoId = clip.id;
            await seekVideo(vid, targetSourceTime, 650);
            vid.playbackRate = speed;
            vid.muted = true;
            if (vid.paused && targetSourceTime < clipDurLimit) {
              vid.play().catch(() => {});
            }
          } else {
            if (!vid.seeking && Math.abs(vid.currentTime - targetSourceTime) > 0.32) {
              await seekVideo(vid, targetSourceTime, 350);
            }
            if (vid.paused && targetSourceTime < clipDurLimit) {
              vid.playbackRate = speed;
              vid.play().catch(() => {});
            }
          }
          sourceEl = vid;
          srcW = vid.videoWidth || width;
          srcH = vid.videoHeight || height;
        }
      }

      if (sourceEl) {
        const fitMode = activeItem.fitMode || project.settings.fitMode;

        if (fitMode === 'blur') {
          if (blurCtx) {
            const bw = blurCanvas.width;
            const bh = blurCanvas.height;
            const coverScale = Math.max(bw / srcW, bh / srcH) * 1.15;
            const dwBlur = srcW * coverScale;
            const dhBlur = srcH * coverScale;
            blurCtx.save();
            blurCtx.fillStyle = '#090A0C';
            blurCtx.fillRect(0, 0, bw, bh);
            blurCtx.filter = 'blur(8px) brightness(0.55)';
            blurCtx.drawImage(sourceEl, (bw - dwBlur) / 2, (bh - dhBlur) / 2, dwBlur, dhBlur);
            blurCtx.restore();
            ctx.drawImage(blurCanvas, 0, 0, width, height);
          } else {
            ctx.save();
            ctx.filter = 'blur(20px) brightness(0.55)';
            const coverScale = Math.max(width / srcW, height / srcH) * 1.15;
            const bw = srcW * coverScale;
            const bh = srcH * coverScale;
            ctx.drawImage(sourceEl, (width - bw) / 2, (height - bh) / 2, bw, bh);
            ctx.restore();
          }
        }

        const frameTransform = computeItemFrameTransform(activeItem, clip.type, itemProgress);
        ctx.save();
        if (filterCss !== 'none') {
          ctx.filter = filterCss;
        }
        ctx.translate(
          width / 2 + (frameTransform.translateXPct / 100) * width,
          height / 2 + (frameTransform.translateYPct / 100) * height
        );
        if (activeItem.rotation) {
          ctx.rotate((activeItem.rotation * Math.PI) / 180);
        }

        const baseScale =
          fitMode === 'fill'
            ? Math.max(width / srcW, height / srcH)
            : Math.min(width / srcW, height / srcH);
        const dw = srcW * baseScale * frameTransform.scale;
        const dh = srcH * baseScale * frameTransform.scale;
        ctx.drawImage(sourceEl, -dw / 2, -dh / 2, dw, dh);
        ctx.restore();
      }

      if (cachedVignetteGradient) {
        ctx.fillStyle = cachedVignetteGradient;
        ctx.fillRect(0, 0, width, height);
      }

      const trans = computeTransitionVisual(activeItem, safeT);
      if (trans.overlayColor) {
        ctx.fillStyle = trans.overlayColor.startsWith('radial') ? 'rgba(251,191,36,0.35)' : trans.overlayColor;
        ctx.fillRect(0, 0, width, height);
      }

      if (activeItem.titleCard?.enabled && itemOffset < activeItem.titleCard.duration) {
        drawCardOverlay(activeItem.titleCard, itemOffset);
      }

      if (
        activeItem.outroCard?.enabled &&
        itemOffset >= Math.max(0, activeItem.duration - activeItem.outroCard.duration)
      ) {
        const outroStart = Math.max(0, activeItem.duration - activeItem.outroCard.duration);
        drawCardOverlay(activeItem.outroCard, itemOffset - outroStart);
      }
    }

    // V2 Overlays: PiP, B-roll, Lower-Thirds, and Stickers
    for (const ov of overlayItems) {
      const ovEnd = ov.timelineStart + ov.duration;
      const isOvActive = safeT >= ov.timelineStart && safeT < ovEnd;
      const ovVid = overlayVideoCache.get(ov.id);
      if (!isOvActive) {
        if (ovVid && !ovVid.paused) {
          try {
            ovVid.pause();
          } catch {}
        }
        continue;
      }

      const ovElapsed = Math.max(0, safeT - ov.timelineStart);
      let ovSourceEl: HTMLImageElement | HTMLVideoElement | undefined;
      if (ov.clipId) {
        const ovClip = clipMap.get(ov.clipId);
        if (ovClip?.type === 'image') {
          ovSourceEl = imageCache.get(ovClip.id);
        } else if (ovClip?.type === 'video' && ovVid) {
          const clipDurLimit =
            Number.isFinite(ovVid.duration) && ovVid.duration > 0 ? ovVid.duration - 0.03 : Infinity;
          const targetTime = Math.min(clipDurLimit, (ov.sourceStart || 0) + ovElapsed);
          if (deterministicOffline) {
            if (!ovVid.paused) {
              try { ovVid.pause(); } catch {}
            }
            ovVid.muted = true;
            await seekVideo(ovVid, targetTime, 450, 0.012);
          } else {
            if (!ovVid.seeking && Math.abs(ovVid.currentTime - targetTime) > 0.35) {
              await seekVideo(ovVid, targetTime, 350);
            }
            if (ovVid.paused && targetTime < clipDurLimit) {
              ovVid.muted = true;
              ovVid.play().catch(() => {});
            }
          }
          ovSourceEl = ovVid;
        }
      }

      drawOverlayItemOnCanvas(ctx, ov, ovElapsed, width, height, ovSourceEl);
    }

    if (options.includeSubtitles) {
      const activeSubs = project.textLayers.filter(
        (tl) => safeT >= tl.timelineStart && safeT < tl.timelineStart + tl.duration
      );
      const maxTextWidth = width * 0.84;

      for (const sub of activeSubs) {
        const palette = getSubtitleStylePalette(sub.style, sub.color, sub.backgroundColor);
        const sizeRatio = Math.max(0.6, Math.min(2.2, (sub.fontSize || 22) / 22));
        const fontPx = Math.round(Math.min(width, height) * 0.038 * sizeRatio);
        const lineHeight = Math.round(fontPx * 1.32);
        const isWordSynced = isWordSyncedSubtitleStyle(sub.style);
        const subAnim = computeSubtitleAnimationState(sub, Math.max(0, safeT - sub.timelineStart));
        const effectiveSubText =
          sub.animation === 'typewriter' && !isWordSynced
            ? sub.text.slice(0, subAnim.visibleCharsCount) +
              (subAnim.visibleCharsCount < sub.text.length ? '|' : '')
            : sub.text;

        ctx.save();
        ctx.font = `${palette.fontWeight} ${fontPx}px "Plus Jakarta Sans", sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'alphabetic';

        const lines = wrapCanvasTextByWidth(ctx, effectiveSubText, maxTextWidth);
        if (lines.length === 0 || subAnim.opacity <= 0.01) {
          ctx.restore();
          continue;
        }

        const maxLineW = Math.max(...lines.map((l) => ctx.measureText(l).width));
        const padX = Math.round(fontPx * 0.72);
        const padY = Math.round(fontPx * 0.42);
        const boxW = Math.min(width * 0.92, maxLineW + padX * 2);
        const boxH = lines.length * lineHeight + padY * 1.5;
        const cy = Math.round(height * Math.max(0.08, Math.min(0.92, sub.positionY)));

        ctx.globalAlpha = ctx.globalAlpha * subAnim.opacity;
        if (subAnim.translateYPct !== 0 || subAnim.scale !== 1) {
          ctx.translate(width / 2, cy + (subAnim.translateYPct / 100) * fontPx * 2);
          ctx.scale(subAnim.scale, subAnim.scale);
          ctx.translate(-width / 2, -cy);
        }

        if (palette.backgroundColor !== 'transparent') {
          ctx.fillStyle = palette.backgroundColor;
          ctx.beginPath();
          ctx.roundRect((width - boxW) / 2, cy - boxH / 2, boxW, boxH, Math.round(fontPx * 0.42));
          ctx.fill();

          if (palette.borderColor) {
            ctx.strokeStyle = palette.borderColor;
            ctx.lineWidth = Math.max(1.5, Math.round(fontPx * 0.07));
            ctx.stroke();
          }
        }

        if (isWordSyncedSubtitleStyle(sub.style)) {
          const activeWordIdx = computeKaraokeWordIndexForLayer(sub, safeT);
          let globalWordCursor = 0;

          ctx.textAlign = 'left';
          const spaceW = ctx.measureText(' ').width;
          lines.forEach((line, idx) => {
            const words = line.split(/\s+/).filter(Boolean);
            const totalW = ctx.measureText(line).width;
            let cursorX = (width - totalW) / 2;
            const ly = cy - boxH / 2 + padY * 0.75 + fontPx * 0.95 + idx * lineHeight;

            for (let wi = 0; wi < words.length; wi++) {
              const word = words[wi];
              const isHighlighted = globalWordCursor === activeWordIdx;
              const isPast = globalWordCursor < activeWordIdx;
              const wordW = ctx.measureText(word).width;

              if (sub.style === 'youtube_block' && isHighlighted) {
                // MrBeast / YouTube Shorts style bright yellow badge
                const bPadX = Math.round(fontPx * 0.22);
                const bPadY = Math.round(fontPx * 0.12);
                ctx.save();
                ctx.fillStyle = '#FFD600';
                ctx.shadowColor = 'rgba(0,0,0,0.45)';
                ctx.shadowBlur = 4;
                ctx.beginPath();
                ctx.roundRect(
                  cursorX - bPadX,
                  ly - fontPx * 0.88,
                  wordW + bPadX * 2,
                  fontPx * 1.08,
                  Math.round(fontPx * 0.2)
                );
                ctx.fill();
                ctx.restore();

                ctx.save();
                ctx.fillStyle = '#000000';
                ctx.shadowColor = 'transparent';
                ctx.fillText(word, cursorX, ly);
                ctx.restore();
              } else if (sub.style === 'tiktok_bounce' && isHighlighted) {
                // TikTok energetic pop/bounce with bold outline
                ctx.save();
                const wordCenter = cursorX + wordW / 2;
                ctx.translate(wordCenter, ly - fontPx * 0.35);
                ctx.scale(1.16, 1.16);
                ctx.translate(-wordCenter, -(ly - fontPx * 0.35));
                ctx.lineWidth = Math.max(3, Math.round(fontPx * 0.16));
                ctx.lineJoin = 'round';
                ctx.strokeStyle = '#000000';
                ctx.strokeText(word, cursorX, ly);
                ctx.fillStyle = '#FFE600';
                ctx.shadowColor = 'rgba(0,0,0,0.95)';
                ctx.shadowBlur = 4;
                ctx.fillText(word, cursorX, ly);
                ctx.restore();
              } else if (sub.style === 'tiktok_bounce') {
                ctx.save();
                ctx.lineWidth = Math.max(2, Math.round(fontPx * 0.12));
                ctx.lineJoin = 'round';
                ctx.strokeStyle = 'rgba(0,0,0,0.85)';
                ctx.strokeText(word, cursorX, ly);
                ctx.fillStyle = isPast ? '#FFFFFF' : 'rgba(255,255,255,0.82)';
                ctx.fillText(word, cursorX, ly);
                ctx.restore();
              } else if (sub.style === 'reel_glow' && isHighlighted) {
                // Neon electric glow bloom
                ctx.save();
                ctx.shadowColor = '#00F0FF';
                ctx.shadowBlur = 14;
                ctx.fillStyle = '#00F0FF';
                ctx.fillText(word, cursorX, ly);
                ctx.fillText(word, cursorX, ly);
                ctx.restore();
              } else {
                ctx.shadowColor = 'rgba(0,0,0,0.8)';
                ctx.shadowBlur = 4;
                ctx.fillStyle = isHighlighted
                  ? palette.activeWordColor
                  : isPast
                    ? '#FFFFFF'
                    : palette.textColor;
                ctx.fillText(word, cursorX, ly);
              }

              cursorX += wordW + spaceW;
              globalWordCursor++;
            }
          });
        } else {
          ctx.shadowColor = 'rgba(0, 0, 0, 0.88)';
          ctx.shadowBlur = sub.style === 'minimal' ? 8 : 4;
          ctx.shadowOffsetY = 2;

          lines.forEach((line, idx) => {
            const ly = cy - boxH / 2 + padY * 0.75 + fontPx * 0.95 + idx * lineHeight;
            if (palette.strokeColor) {
              ctx.lineWidth = Math.max(3, Math.round(fontPx * 0.16));
              ctx.lineJoin = 'round';
              ctx.strokeStyle = palette.strokeColor;
              ctx.strokeText(line, width / 2, ly, width * 0.88);
            }
            ctx.fillStyle = palette.textColor;
            ctx.fillText(line, width / 2, ly, width * 0.88);
          });
        }

        ctx.restore();
      }
    }

    if (options.includeLetterbox && project.settings.letterbox !== 'none') {
      const barRatio = project.settings.letterbox === '2.39:1' ? 0.12 : 0.06;
      const barH = Math.round(height * barRatio);
      ctx.fillStyle = '#000000';
      ctx.fillRect(0, 0, width, barH);
      ctx.fillRect(0, height - barH, width, barH);
    }

    if (project.settings.watermarkText?.trim()) {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.56)';
      ctx.textAlign = 'right';
      ctx.font = `600 ${Math.round(height * 0.022)}px "Plus Jakarta Sans", sans-serif`;
      ctx.fillText(project.settings.watermarkText.trim(), width - 24, 34);
    }

    ctx.restore();
  };

  try {
    if (navWithWake?.wakeLock?.request) {
      try {
        wakeLock = await navWithWake.wakeLock.request('screen');
      } catch {
        wakeLock = null;
      }
    }

    // Pre-seek the very first video clip BEFORE starting MediaRecorder so frame 0 renders instantly
    const firstItem = sortedItems[0];
    const firstClip = firstItem ? clipMap.get(firstItem.clipId) : undefined;
    if (firstItem && firstClip?.type === 'video') {
      const firstVid = videoCache.get(firstClip.id);
      if (firstVid) {
        await seekVideo(firstVid, firstItem.sourceStart, 1000);
      }
    }

    // Try fast offline WebCodecs MP4 pipeline first when supported and selected
    if (canTryWebCodecs) {
      try {
        const codecCandidates = pickH264CodecCandidates(width, height, renderFps);
        let selectedVideoConfig: VideoEncoderConfig | null = null;

        for (const codec of codecCandidates) {
          for (const accel of ['prefer-hardware', 'no-preference'] as const) {
            try {
              const check = await VideoEncoder.isConfigSupported({
                codec,
                width,
                height,
                bitrate: videoBitrate,
                framerate: renderFps,
                hardwareAcceleration: accel
              });
              if (check.supported && check.config) {
                selectedVideoConfig = check.config;
                break;
              }
            } catch {
              // continue candidate search
            }
          }
          if (selectedVideoConfig) break;
        }

        let selectedAudioConfig: AudioEncoderConfig | null = null;
        if (selectedVideoConfig && hasDecodableAudioSources) {
          try {
            const audioCheck = await AudioEncoder.isConfigSupported({
              codec: 'mp4a.40.2',
              sampleRate: 48_000,
              numberOfChannels: 2,
              bitrate: 192_000
            });
            if (audioCheck.supported && audioCheck.config) {
              selectedAudioConfig = audioCheck.config;
            }
          } catch {
            selectedAudioConfig = null;
          }
        }

        if (selectedVideoConfig && (!hasDecodableAudioSources || selectedAudioConfig)) {
          options.onProgress(10, 'Szybkie renderowanie offline (WebCodecs MP4)...');
          const totalFrames = Math.max(1, Math.ceil(totalDuration * renderFps));
          const target = new ArrayBufferTarget();
          const muxer = new Muxer({
            target,
            video: {
              codec: 'avc',
              width,
              height,
              frameRate: renderFps
            },
            ...(selectedAudioConfig
              ? {
                  audio: {
                    codec: 'aac',
                    numberOfChannels: 2,
                    sampleRate: 48_000
                  }
                }
              : {}),
            fastStart: 'in-memory',
            firstTimestampBehavior: 'offset'
          });

          let encoderFatalError: Error | null = null;
          const videoEncoder = new VideoEncoder({
            output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
            error: (err) => {
              encoderFatalError = err instanceof Error ? err : new Error(String(err));
            }
          });
          videoEncoder.configure(selectedVideoConfig);

          let audioEncoder: AudioEncoder | null = null;
          if (selectedAudioConfig && hasDecodableAudioSources) {
            audioEncoder = new AudioEncoder({
              output: (chunk, meta) => muxer.addAudioChunk(chunk, meta),
              error: (err) => {
                encoderFatalError = err instanceof Error ? err : new Error(String(err));
              }
            });
            audioEncoder.configure(selectedAudioConfig);
          }

          try {
            // 1. Offline audio mixing & AAC encoding in one deterministic pass
            if (audioEncoder && selectedAudioConfig) {
              options.onProgress(12, 'Miksowanie dźwięku offline (48 kHz AAC)...');
              const sampleRate = 48_000;
              const totalAudioFrames = Math.max(1024, Math.ceil(totalDuration * sampleRate));
              const offlineAudioCtx = new OfflineAudioContext(2, totalAudioFrames, sampleRate);
              const anyAudio = scheduleAudioGraphIntoContext(
                offlineAudioCtx,
                offlineAudioCtx.destination,
                0
              );
              if (anyAudio) {
                const mixedBuf = await offlineAudioCtx.startRendering();
                const left = mixedBuf.getChannelData(0);
                const right =
                  mixedBuf.numberOfChannels > 1 ? mixedBuf.getChannelData(1) : left;
                const chunkFrames = 1024;
                for (let offset = 0; offset < mixedBuf.length; offset += chunkFrames) {
                  if (options.signal?.aborted) throw new Error('Eksport został anulowany.');
                  if (encoderFatalError) throw encoderFatalError;
                  while (audioEncoder.encodeQueueSize > 16) {
                    await new Promise((r) => setTimeout(r, 4));
                  }
                  const count = Math.min(chunkFrames, mixedBuf.length - offset);
                  const planar = new Float32Array(count * 2);
                  planar.set(left.subarray(offset, offset + count), 0);
                  planar.set(right.subarray(offset, offset + count), count);
                  const audioData = new AudioData({
                    format: 'f32-planar',
                    sampleRate,
                    numberOfFrames: count,
                    numberOfChannels: 2,
                    timestamp: Math.round((offset * 1_000_000) / sampleRate),
                    data: planar
                  });
                  audioEncoder.encode(audioData);
                  audioData.close();
                }
              }
              await audioEncoder.flush();
              audioEncoder.close();
              audioEncoder = null;
            }

            // 2. Deterministic offline frame-by-frame render & H.264 encode
            const frameDurationUs = Math.round(1_000_000 / renderFps);
            const gopInterval = Math.max(15, renderFps * 2);

            for (let frameIdx = 0; frameIdx < totalFrames; frameIdx++) {
              if (options.signal?.aborted) throw new Error('Eksport został anulowany.');
              if (encoderFatalError) throw encoderFatalError;

              while (videoEncoder.encodeQueueSize >= 6) {
                if (options.signal?.aborted) throw new Error('Eksport został anulowany.');
                await new Promise((r) => setTimeout(r, 8));
              }

              const simT = Math.min(totalDuration - 0.0005, frameIdx / renderFps);
              await drawFrameAt(simT, true);

              const timestampUs = Math.round((frameIdx * 1_000_000) / renderFps);
              const frame = new VideoFrame(canvas, {
                timestamp: timestampUs,
                duration: frameDurationUs
              });
              try {
                videoEncoder.encode(frame, {
                  keyFrame: frameIdx === 0 || frameIdx % gopInterval === 0
                });
              } finally {
                frame.close();
              }

              if (frameIdx % 4 === 0 || frameIdx === totalFrames - 1) {
                const pct = Math.min(97, Math.round(16 + ((frameIdx + 1) / totalFrames) * 81));
                options.onProgress(
                  pct,
                  `WebCodecs Offline ${renderFps} FPS · klatka ${frameIdx + 1}/${totalFrames}`
                );
                await new Promise((r) => setTimeout(r, 0));
              }
            }

            if (encoderFatalError) throw encoderFatalError;
            options.onProgress(98, 'Pakowanie MP4 (Fast-Start)...');
            await videoEncoder.flush();
            videoEncoder.close();
            muxer.finalize();

            const blob = new Blob([target.buffer], { type: 'video/mp4' });
            if (blob.size === 0) {
              throw new Error('Wygenerowany plik MP4 jest pusty.');
            }
            const blobUrl = URL.createObjectURL(blob);
            options.onProgress(100, 'Eksport MP4 zakończony pomyślnie');
            return {
              blob,
              blobUrl,
              mimeType: 'video/mp4',
              fileExtension: 'mp4',
              durationSec: totalDuration,
              width,
              height,
              warnings: Array.from(new Set(audioDecodeWarnings)),
              engineUsed: 'webcodecs'
            };
          } finally {
            try {
              if (videoEncoder.state !== 'closed') videoEncoder.close();
            } catch {}
            try {
              if (audioEncoder && audioEncoder.state !== 'closed') audioEncoder.close();
            } catch {}
          }
        }
      } catch (wcErr) {
        if (options.signal?.aborted || (wcErr instanceof Error && wcErr.message.includes('anulowany'))) {
          throw wcErr;
        }
        if (enginePref === 'webcodecs_offline') {
          throw wcErr instanceof Error
            ? wcErr
            : new Error('Eksport WebCodecs nie powiódł się na tym urządzeniu.');
        }
        // In 'auto' mode, cleanly fall through to MediaRecorder compatibility mode
        options.onProgress(10, 'Przełączanie na tryb zgodności (MediaRecorder)...');
      }
    }

    // Fallback / Compatibility Real-Time Pipeline (MediaRecorder + live WebAudio)
    if (typeof MediaRecorder === 'undefined' || typeof canvas.captureStream !== 'function' || typeof MediaStream === 'undefined') {
      throw new Error('Ta przeglądarka nie obsługuje nagrywania wideo MediaRecorder.');
    }

    let audioCtx: AudioContext | null = null;
    let audioDestNode: MediaStreamAudioDestinationNode | null = null;
    const audioSources: AudioBufferSourceNode[] = [];
    const combinedTracks: MediaStreamTrack[] = [];

    let videoStream: MediaStream;
    try {
      videoStream = canvas.captureStream(0);
    } catch {
      videoStream = canvas.captureStream(renderFps);
    }
    const activeVideoTrack = videoStream.getVideoTracks()[0] as
      | (MediaStreamTrack & { requestFrame?: () => void })
      | undefined;
    videoStream.getVideoTracks().forEach((tr) => combinedTracks.push(tr));

    let hasMixedAudio = false;
    if (hasDecodableAudioSources && typeof AudioContext !== 'undefined') {
      audioCtx = new AudioContext();
      if (audioCtx.state === 'suspended') {
        await audioCtx.resume().catch(() => {});
      }
      audioDestNode = audioCtx.createMediaStreamDestination();
      if (audioCtx.state !== 'running') {
        await audioCtx.resume().catch(() => {});
      }
      if (audioCtx.state !== 'running') {
        await audioCtx.close().catch(() => {});
        combinedTracks.forEach((t) => t.stop());
        throw new Error('Przeglądarka nie uruchomiła miksera audio. Sprawdź uprawnienia i ponów eksport.');
      }
      audioDestNode.stream.getAudioTracks().forEach((tr) => combinedTracks.push(tr));
      hasMixedAudio = true;
    }

    const finalStream = new MediaStream(combinedTracks);
    const { mimeType, ext } = pickSupportedMimeType(hasMixedAudio);
    const chunks: BlobPart[] = [];
    let recorder: MediaRecorder;
    try {
      recorder = new MediaRecorder(finalStream, {
        mimeType: MediaRecorder.isTypeSupported(mimeType) ? mimeType : undefined,
        videoBitsPerSecond: videoBitrate,
        ...(hasMixedAudio ? { audioBitsPerSecond: 192_000 } : {})
      });
    } catch {
      recorder = new MediaRecorder(finalStream, {
        mimeType: MediaRecorder.isTypeSupported(mimeType) ? mimeType : undefined
      });
    }

    const actualMimeType = recorder.mimeType || mimeType;
    const actualFileExtension = actualMimeType.includes('mp4')
      ? 'mp4'
      : actualMimeType.includes('webm')
        ? 'webm'
        : ext;

    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) chunks.push(ev.data);
    };

    const stopPromise = new Promise<Blob>((resolve, reject) => {
      recorder.onstop = () => resolve(new Blob(chunks, { type: actualMimeType }));
      recorder.onerror = () => reject(new Error('Błąd kodera wideo podczas zapisu strumienia.'));
    });
    void stopPromise.catch(() => {});

    try {
      await drawFrameAt(0, false);
      const recorderStarted = new Promise<void>((resolve) => {
        const done = () => resolve();
        recorder.addEventListener('start', done, { once: true });
        window.setTimeout(done, 800);
      });
      recorder.start(250);
      activeVideoTrack?.requestFrame?.();
      await Promise.race([
        recorderStarted,
        (async () => {
          for (let i = 0; i < 12 && recorder.state === 'recording'; i++) {
            await new Promise((r) => setTimeout(r, 40));
            activeVideoTrack?.requestFrame?.();
          }
        })()
      ]);

      let audioAnchorTime = 0;
      if (hasMixedAudio && audioCtx && audioDestNode) {
        if (audioCtx.state === 'suspended') {
          await audioCtx.resume().catch(() => {});
        }
        audioAnchorTime = audioCtx.currentTime + 0.04;
        scheduleAudioGraphIntoContext(audioCtx, audioDestNode, audioAnchorTime, audioSources);
      }

      const frameIntervalMs = getRenderFrameIntervalMs(renderFps);
      let simT = 0;
      let lastPerf = performance.now();
      let lastProgressAt = 0;

      while (simT < totalDuration - 0.001) {
        if (options.signal?.aborted) {
          throw new Error('Eksport został anulowany.');
        }
        await new Promise((r) => setTimeout(r, Math.max(4, Math.min(28, frameIntervalMs * 0.75))));
        if (options.signal?.aborted) {
          throw new Error('Eksport został anulowany.');
        }
        const nowPerf = performance.now();
        const rawStepSec = Math.max(0.001, (nowPerf - lastPerf) / 1000);
        lastPerf = nowPerf;

        const audioElapsedSec =
          hasMixedAudio && audioCtx ? Math.max(0, audioCtx.currentTime - audioAnchorTime) : 0;

        simT = computeNextRenderTime({
          hasMixedAudio,
          audioElapsedSec,
          currentSimTime: simT,
          rawStepSec,
          frameIntervalMs,
          totalDuration
        });

        await drawFrameAt(Math.min(totalDuration - 0.001, simT), false);
        activeVideoTrack?.requestFrame?.();

        if (nowPerf - lastProgressAt >= 120 || simT >= totalDuration - 0.01) {
          lastProgressAt = nowPerf;
          const pct = Math.min(96, Math.round(12 + (simT / totalDuration) * 84));
          options.onProgress(pct, `Nagrywanie ${renderFps} FPS (tryb zgodności)...`);
        }
      }

      // Hold the tail frame briefly so MediaRecorder flushes the final GOP & audio tail cleanly
      await drawFrameAt(Math.max(0, totalDuration - 0.01), false);
      activeVideoTrack?.requestFrame?.();
      await new Promise((r) => setTimeout(r, 180));

      if (options.signal?.aborted) {
        throw new Error('Eksport został anulowany.');
      }

      options.onProgress(98, 'Finalizowanie pliku wideo...');
      if (recorder.state === 'recording') {
        try {
          recorder.requestData();
        } catch {}
        recorder.stop();
      }

      const blob = await stopPromise;
      if (blob.size === 0) {
        throw new Error('Wygenerowany plik wideo jest pusty.');
      }
      const blobUrl = URL.createObjectURL(blob);
      options.onProgress(100, 'Eksport zakończony pomyślnie');
      return {
        blob,
        blobUrl,
        mimeType: actualMimeType,
        fileExtension: actualFileExtension,
        durationSec: totalDuration,
        width,
        height,
        warnings: Array.from(new Set(audioDecodeWarnings)),
        engineUsed: 'mediarecorder'
      };
    } finally {
      if (recorder.state === 'recording') {
        try { recorder.stop(); } catch {}
      }
      audioSources.forEach((s) => { try { s.stop(); } catch {} });
      if (audioCtx) await audioCtx.close().catch(() => {});
      combinedTracks.forEach((tr) => tr.stop());
    }
  } finally {
    pauseActiveVideo();
    releaseCachedVideos();
    blurCanvas.width = 0;
    blurCanvas.height = 0;
    canvas.width = 0;
    canvas.height = 0;
    canvas.remove();
    if (wakeLock) {
      await wakeLock.release().catch(() => {});
      wakeLock = null;
    }
  }
}

export interface RenderThumbnailOptions {
  width?: number;
  height?: number;
  mimeType?: 'image/jpeg' | 'image/png';
  quality?: number;
  includeSubtitles?: boolean;
  includeLetterbox?: boolean;
}

export interface RenderThumbnailResult {
  blob: Blob;
  width: number;
  height: number;
}

/**
 * Renders a single high-resolution frame from the project sequence as an image (JPEG/PNG)
 * for use as video cover, YouTube/TikTok thumbnail, or poster frame.
 */
export async function renderProjectThumbnailToBlob(
  project: ProjectState,
  timeSec: number,
  options: RenderThumbnailOptions = {}
): Promise<RenderThumbnailResult> {
  const sortedItems = [...project.timelineItems].sort((a, b) => a.timelineStart - b.timelineStart);
  if (sortedItems.length === 0) {
    throw new Error('Oś czasu jest pusta. Dodaj przynajmniej jedno ujęcie, aby utworzyć okładkę.');
  }

  const rawDims = getResolutionDimensions('1080p', project.settings.aspectRatio);
  const width = options.width || rawDims.width;
  const height = options.height || rawDims.height;
  const mimeType = options.mimeType || 'image/jpeg';
  const quality = typeof options.quality === 'number' ? options.quality : 0.92;
  const includeSubtitles = options.includeSubtitles ?? true;
  const includeLetterbox = options.includeLetterbox ?? (project.settings.letterbox !== 'none');

  if (typeof document === 'undefined') {
    throw new Error('Renderowanie miniaturki wymaga środowiska DOM.');
  }

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) {
    throw new Error('Nie można zainicjalizować kontekstu Canvas 2D.');
  }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  const clipMap = new Map(project.mediaLibrary.map((c) => [c.id, c]));
  const safeT = Math.max(0, timeSec);

  // Find active item
  const activeItem = sortedItems.find(
    (it) => safeT >= it.timelineStart && safeT < it.timelineStart + it.duration
  ) || sortedItems[sortedItems.length - 1];

  ctx.fillStyle = '#0B0C0E';
  ctx.fillRect(0, 0, width, height);

  if (activeItem) {
    const clip = clipMap.get(activeItem.clipId);
    if (clip) {
      const itemOffset = safeT - activeItem.timelineStart;
      const itemProgress = Math.min(1, Math.max(0, itemOffset / Math.max(0.1, activeItem.duration)));
      const filterCss = computeColorFilterCss(project.settings.colorGrade, activeItem.colorAdjustments);

      let sourceEl: HTMLImageElement | HTMLVideoElement | null = null;
      let srcW = width;
      let srcH = height;

      if (clip.type === 'image') {
        const src = clip.objectUrl || clip.thumbnailUrl;
        if (src) {
          sourceEl = await loadImage(src);
          if (sourceEl) {
            srcW = sourceEl.naturalWidth || width;
            srcH = sourceEl.naturalHeight || height;
          }
        }
      } else if (clip.type === 'video') {
        const src = clip.objectUrl;
        if (src) {
          const vid = await loadVideo(src);
          if (vid) {
            const speed = Math.max(0.25, Math.min(4, activeItem.speed || 1));
            const targetSec = activeItem.sourceStart + itemOffset * speed;
            await seekVideo(vid, targetSec, 800);
            sourceEl = vid;
            srcW = vid.videoWidth || width;
            srcH = vid.videoHeight || height;
          }
        }
      }

      if (sourceEl) {
        const fitMode = activeItem.fitMode || project.settings.fitMode;

        if (fitMode === 'blur') {
          ctx.save();
          ctx.filter = 'blur(20px) brightness(0.55)';
          const coverScale = Math.max(width / srcW, height / srcH) * 1.15;
          const bw = srcW * coverScale;
          const bh = srcH * coverScale;
          ctx.drawImage(sourceEl, (width - bw) / 2, (height - bh) / 2, bw, bh);
          ctx.restore();
        }

        const frameTransform = computeItemFrameTransform(activeItem, clip.type, itemProgress);
        ctx.save();
        if (filterCss !== 'none') {
          ctx.filter = filterCss;
        }
        ctx.translate(
          width / 2 + (frameTransform.translateXPct / 100) * width,
          height / 2 + (frameTransform.translateYPct / 100) * height
        );
        if (activeItem.rotation) {
          ctx.rotate((activeItem.rotation * Math.PI) / 180);
        }

        const baseScale =
          fitMode === 'fill'
            ? Math.max(width / srcW, height / srcH)
            : Math.min(width / srcW, height / srcH);
        const dw = srcW * baseScale * frameTransform.scale;
        const dh = srcH * baseScale * frameTransform.scale;
        ctx.drawImage(sourceEl, -dw / 2, -dh / 2, dw, dh);
        ctx.restore();

        if (sourceEl instanceof HTMLVideoElement) {
          try {
            sourceEl.pause();
            sourceEl.removeAttribute('src');
            sourceEl.load();
          } catch {}
        }
      }

      if (project.settings.colorGrade.vignette > 0) {
        const vAlpha = (project.settings.colorGrade.vignette / 100) * 0.78;
        const grad = ctx.createRadialGradient(
          width / 2,
          height / 2,
          Math.min(width, height) * 0.28,
          width / 2,
          height / 2,
          Math.max(width, height) * 0.72
        );
        grad.addColorStop(0, 'rgba(0,0,0,0)');
        grad.addColorStop(1, `rgba(0,0,0,${vAlpha.toFixed(3)})`);
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, width, height);
      }

      // Draw active titleCard / outroCard for thumbnail parity
      if (activeItem.titleCard && itemOffset < activeItem.titleCard.duration) {
        drawAnimatedCardOnCanvas(ctx, activeItem.titleCard, itemOffset, width, height);
      }
      if (
        activeItem.outroCard &&
        itemOffset >= activeItem.duration - activeItem.outroCard.duration
      ) {
        const outroElapsed = itemOffset - (activeItem.duration - activeItem.outroCard.duration);
        drawAnimatedCardOnCanvas(ctx, activeItem.outroCard, Math.max(0, outroElapsed), width, height);
      }
    }
  }

  // Draw V2 overlay items with proper (ctx, ov, elapsedSec, width, height, sourceEl) signature
  const overlays = [...(project.overlayItems || [])].sort(
    (a, b) => a.timelineStart - b.timelineStart
  );
  for (const ov of overlays) {
    if (safeT < ov.timelineStart || safeT >= ov.timelineStart + ov.duration) continue;
    const ovElapsed = Math.max(0, safeT - ov.timelineStart);
    let ovSourceEl: HTMLImageElement | HTMLVideoElement | undefined;
    if ((ov.kind === 'pip' || ov.kind === 'broll') && ov.clipId) {
      const ovClip = clipMap.get(ov.clipId);
      if (ovClip?.type === 'image') {
        const src = ovClip.objectUrl || ovClip.thumbnailUrl;
        if (src) ovSourceEl = (await loadImage(src)) || undefined;
      } else if (ovClip?.type === 'video' && ovClip.objectUrl) {
        const ovVid = await loadVideo(ovClip.objectUrl);
        if (ovVid) {
          const ovTargetSec = (ov.sourceStart ?? 0) + ovElapsed;
          await seekVideo(ovVid, ovTargetSec, 650);
          ovSourceEl = ovVid;
        }
      }
    }
    drawOverlayItemOnCanvas(ctx, ov, ovElapsed, width, height, ovSourceEl);
    if (ovSourceEl instanceof HTMLVideoElement) {
      try {
        ovSourceEl.pause();
        ovSourceEl.removeAttribute('src');
        ovSourceEl.load();
      } catch {}
    }
  }

  // Draw Subtitles
  if (includeSubtitles) {
    const activeSubs = project.textLayers.filter(
      (tl) => safeT >= tl.timelineStart && safeT < tl.timelineStart + tl.duration
    );
    const maxTextWidth = width * 0.84;

    for (const sub of activeSubs) {
      const palette = getSubtitleStylePalette(sub.style, sub.color, sub.backgroundColor);
      const sizeRatio = Math.max(0.6, Math.min(2.2, (sub.fontSize || 22) / 22));
      const fontPx = Math.round(Math.min(width, height) * 0.038 * sizeRatio);
      const lineHeight = Math.round(fontPx * 1.32);
      const isWordSynced = isWordSyncedSubtitleStyle(sub.style);
      const rawElapsed = Math.max(0, safeT - sub.timelineStart);
      const settledElapsed = rawElapsed < 0.08 ? Math.min(0.45, sub.duration * 0.4) : rawElapsed;
      const subAnim = computeSubtitleAnimationState(sub, settledElapsed);
      const effectiveSubText =
        sub.animation === 'typewriter' && !isWordSynced
          ? sub.text.slice(0, subAnim.visibleCharsCount) +
            (subAnim.visibleCharsCount < sub.text.length ? '|' : '')
          : sub.text;

      ctx.save();
      ctx.font = `${palette.fontWeight} ${fontPx}px "Plus Jakarta Sans", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'alphabetic';

      const lines = wrapCanvasTextByWidth(ctx, effectiveSubText, maxTextWidth);
      if (lines.length === 0 || subAnim.opacity <= 0.01) {
        ctx.restore();
        continue;
      }

      const maxLineW = Math.max(...lines.map((l) => ctx.measureText(l).width));
      const padX = Math.round(fontPx * 0.72);
      const padY = Math.round(fontPx * 0.42);
      const boxW = Math.min(width * 0.92, maxLineW + padX * 2);
      const boxH = lines.length * lineHeight + padY * 1.5;
      const cy = Math.round(height * Math.max(0.08, Math.min(0.92, sub.positionY)));

      ctx.globalAlpha = ctx.globalAlpha * subAnim.opacity;
      if (subAnim.translateYPct !== 0 || subAnim.scale !== 1) {
        ctx.translate(width / 2, cy + (subAnim.translateYPct / 100) * fontPx * 2);
        ctx.scale(subAnim.scale, subAnim.scale);
        ctx.translate(-width / 2, -cy);
      }

      if (palette.backgroundColor !== 'transparent') {
        ctx.fillStyle = palette.backgroundColor;
        ctx.beginPath();
        ctx.roundRect((width - boxW) / 2, cy - boxH / 2, boxW, boxH, Math.round(fontPx * 0.42));
        ctx.fill();
        if (palette.borderColor) {
          ctx.strokeStyle = palette.borderColor;
          ctx.lineWidth = Math.max(1.5, Math.round(fontPx * 0.07));
          ctx.stroke();
        }
      }

      if (isWordSyncedSubtitleStyle(sub.style)) {
        const activeWordIdx = computeKaraokeWordIndexForLayer(sub, safeT);
        let globalWordCursor = 0;
        ctx.textAlign = 'left';
        const spaceW = ctx.measureText(' ').width;

        lines.forEach((line, idx) => {
          const words = line.split(/\s+/).filter(Boolean);
          const totalW = ctx.measureText(line).width;
          let cursorX = (width - totalW) / 2;
          const ly = cy - boxH / 2 + padY * 0.75 + fontPx * 0.95 + idx * lineHeight;

          for (let wi = 0; wi < words.length; wi++) {
            const word = words[wi];
            const isHighlighted = globalWordCursor === activeWordIdx;
            const isPast = globalWordCursor < activeWordIdx;
            const wordW = ctx.measureText(word).width;

            if (sub.style === 'youtube_block' && isHighlighted) {
              const bPadX = Math.round(fontPx * 0.22);
              ctx.save();
              ctx.fillStyle = '#FFD600';
              ctx.beginPath();
              ctx.roundRect(
                cursorX - bPadX,
                ly - fontPx * 0.88,
                wordW + bPadX * 2,
                fontPx * 1.08,
                Math.round(fontPx * 0.2)
              );
              ctx.fill();
              ctx.restore();

              ctx.save();
              ctx.fillStyle = '#000000';
              ctx.fillText(word, cursorX, ly);
              ctx.restore();
            } else if (sub.style === 'tiktok_bounce' && isHighlighted) {
              ctx.save();
              const wordCenter = cursorX + wordW / 2;
              ctx.translate(wordCenter, ly - fontPx * 0.35);
              ctx.scale(1.16, 1.16);
              ctx.translate(-wordCenter, -(ly - fontPx * 0.35));
              ctx.lineWidth = Math.max(3, Math.round(fontPx * 0.16));
              ctx.strokeStyle = '#000000';
              ctx.strokeText(word, cursorX, ly);
              ctx.fillStyle = '#FFE600';
              ctx.fillText(word, cursorX, ly);
              ctx.restore();
            } else if (sub.style === 'reel_glow' && isHighlighted) {
              ctx.save();
              ctx.shadowColor = '#00F0FF';
              ctx.shadowBlur = 14;
              ctx.fillStyle = '#00F0FF';
              ctx.fillText(word, cursorX, ly);
              ctx.restore();
            } else {
              ctx.fillStyle = isHighlighted
                ? palette.activeWordColor
                : isPast
                  ? '#FFFFFF'
                  : palette.textColor;
              ctx.fillText(word, cursorX, ly);
            }

            cursorX += wordW + spaceW;
            globalWordCursor++;
          }
        });
      } else {
        lines.forEach((line, idx) => {
          const ly = cy - boxH / 2 + padY * 0.75 + fontPx * 0.95 + idx * lineHeight;
          if (palette.strokeColor) {
            ctx.lineWidth = Math.max(3, Math.round(fontPx * 0.16));
            ctx.strokeStyle = palette.strokeColor;
            ctx.strokeText(line, width / 2, ly, width * 0.88);
          }
          ctx.fillStyle = palette.textColor;
          ctx.fillText(line, width / 2, ly, width * 0.88);
        });
      }

      ctx.restore();
    }
  }

  // Draw Letterbox bars if requested
  if (includeLetterbox && project.settings.letterbox !== 'none') {
    const targetRatio = project.settings.letterbox === '2.39:1' ? 2.39 : 1.85;
    const currentRatio = width / height;
    if (targetRatio > currentRatio) {
      const activeH = width / targetRatio;
      const barH = Math.round((height - activeH) / 2);
      ctx.fillStyle = '#000000';
      ctx.fillRect(0, 0, width, barH);
      ctx.fillRect(0, height - barH, width, barH);
    }
  }

  // Draw Watermark
  if (project.settings.watermarkText.trim()) {
    ctx.save();
    ctx.font = `600 ${Math.round(height * 0.024)}px "Plus Jakarta Sans", sans-serif`;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.65)';
    ctx.textAlign = 'right';
    ctx.fillText(project.settings.watermarkText, width - 24, 32);
    ctx.restore();
  }

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => {
        if (b) resolve(b);
        else reject(new Error('Nie udało się utworzyć pliku graficznego okładki.'));
      },
      mimeType,
      quality
    );
  });

  // Keep a single encoded representation. Callers create a short-lived object
  // URL for the preview instead of holding a second base64 copy in memory.
  canvas.width = 0;
  canvas.height = 0;

  return {
    blob,
    width,
    height
  };
}
