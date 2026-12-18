import type { ExportQuality, ExportResolution, ProjectState } from '../types/project';
import {
  computeColorFilterCss,
  computeItemFrameTransform,
  computeTransitionVisual,
  getAudioTrackDuckFactor,
  getAudioTrackFadeGain,
  getResolutionDimensions,
  getTotalTimelineDuration,
  wrapSubtitleLines
} from './timelineEngine';

export interface RenderExportOptions {
  resolution: ExportResolution;
  fps: 24 | 30 | 60;
  quality: ExportQuality;
  includeSubtitles: boolean;
  includeLetterbox: boolean;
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
}

/** Returns the frame interval used by the real-time canvas renderer. */
export function getRenderFrameIntervalMs(fps: RenderExportOptions['fps']): number {
  return 1000 / fps;
}

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    const timeout = window.setTimeout(() => {
      img.onload = null;
      img.onerror = null;
      resolve(null);
    }, 15_000);
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      window.clearTimeout(timeout);
      resolve(img);
    };
    img.onerror = () => {
      window.clearTimeout(timeout);
      resolve(null);
    };
    img.src = src;
  });
}

function loadVideo(src: string): Promise<HTMLVideoElement | null> {
  return new Promise((resolve) => {
    const video = document.createElement('video');
    let settled = false;
    const finish = (loaded: boolean) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeout);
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
    const timeout = window.setTimeout(() => finish(video.readyState >= 2), 15_000);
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

async function seekVideo(video: HTMLVideoElement, targetSec: number, timeoutMs = 600): Promise<void> {
  if (!Number.isFinite(targetSec)) return;
  const clamped = Math.max(
    0,
    Number.isFinite(video.duration) && video.duration > 0 ? Math.min(video.duration - 0.02, targetSec) : targetSec
  );
  if (Math.abs(video.currentTime - clamped) <= 0.04) return;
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
  if (typeof MediaRecorder === 'undefined') {
    throw new Error('Ta przeglądarka nie obsługuje nagrywania wideo. Otwórz Kapi-Studio w aktualnym Chrome, Edge lub Safari.');
  }
  if (typeof HTMLCanvasElement === 'undefined' || typeof HTMLCanvasElement.prototype.captureStream !== 'function') {
    throw new Error('Ta przeglądarka nie udostępnia strumienia obrazu Canvas potrzebnego do eksportu.');
  }
  if (typeof MediaStream === 'undefined') {
    throw new Error('Ta przeglądarka nie obsługuje strumieni multimedialnych wymaganych przez eksport.');
  }

  const rawDims = getResolutionDimensions(options.resolution, project.settings.aspectRatio);
  const deviceMemory = typeof navigator !== 'undefined'
    ? (navigator as Navigator & { deviceMemory?: number }).deviceMemory
    : undefined;
  const isCompactViewport =
    typeof window.matchMedia === 'function' && window.matchMedia('(max-width: 1023px)').matches;
  const isLowMemoryDevice = typeof deviceMemory === 'number' && deviceMemory > 0 && deviceMemory < 6;
  const canRenderFull4k = !isCompactViewport && !isLowMemoryDevice;
  const maxDim = options.resolution === '4k'
    ? (canRenderFull4k ? 3840 : 2560)
    : options.resolution === '720p' ? 1280 : 1920;
  const scaleFactor = Math.min(1, maxDim / Math.max(rawDims.width, rawDims.height));
  const width = Math.max(360, Math.round((rawDims.width * scaleFactor) / 2) * 2);
  const height = Math.max(360, Math.round((rawDims.height * scaleFactor) / 2) * 2);

  options.onProgress(
    4,
    options.resolution === '4k' && !canRenderFull4k
      ? 'Urządzenie mobilne / oszczędne pamięci: bezpieczne renderowanie do 2560 px na dłuższym boku...'
      : 'Ładowanie materiałów wideo i zdjęć...'
  );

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
  ctx.imageSmoothingQuality = isCompactViewport || isLowMemoryDevice ? 'medium' : 'high';

  // Reusable tiny offscreen canvas for fast blur-backdrop framing (20-40x faster on mobile than full-res blur)
  const blurCanvas = document.createElement('canvas');
  blurCanvas.width = width >= height ? 160 : Math.max(90, Math.round((160 * width) / height));
  blurCanvas.height = height > width ? 160 : Math.max(90, Math.round((160 * height) / width));
  const blurCtx = blurCanvas.getContext('2d', { alpha: false });
  if (blurCtx) {
    blurCtx.imageSmoothingEnabled = true;
  }

  // Pre-build vignette gradient once instead of allocating on every rendered frame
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

  // Keep mobile screen awake during real-time export when supported (acquired inside try/finally)
  type WakeLockHandle = { release: () => Promise<void> };
  let wakeLock: WakeLockHandle | null = null;
  const navWithWake = typeof navigator !== 'undefined'
    ? (navigator as Navigator & { wakeLock?: { request: (type: 'screen') => Promise<WakeLockHandle> } })
    : undefined;

  const clipMap = new Map(project.mediaLibrary.map((clip) => [clip.id, clip]));
  const imageCache = new Map<string, HTMLImageElement>();
  const videoCache = new Map<string, HTMLVideoElement>();
  const failedSources = new Set<string>();

  const uniqueClipsToLoad = new Map<string, NonNullable<ReturnType<typeof clipMap.get>>>();
  for (const item of sortedItems) {
    if (options.signal?.aborted) throw new Error('Eksport został anulowany.');
    const clip = clipMap.get(item.clipId);
    if (!clip) {
      failedSources.add(`Brak materiału o identyfikatorze ${item.clipId}`);
      continue;
    }
    if (clip.type === 'image' || clip.type === 'video') {
      uniqueClipsToLoad.set(clip.id, clip);
    }
  }

  const clipLoadList = Array.from(uniqueClipsToLoad.values());
  for (let i = 0; i < clipLoadList.length; i += 4) {
    if (options.signal?.aborted) throw new Error('Eksport został anulowany.');
    const batch = clipLoadList.slice(i, i + 4);
    await Promise.all(
      batch.map(async (clip) => {
        // A video must use its original source, never its still thumbnail.
        const src = clip.type === 'video' ? clip.objectUrl : clip.objectUrl || clip.thumbnailUrl;
        if (!src) {
          failedSources.add(clip.name);
          return;
        }
        if (clip.type === 'image') {
          const img = await loadImage(src);
          if (img) imageCache.set(clip.id, img);
          else failedSources.add(clip.name);
        } else {
          const vid = await loadVideo(src);
          if (vid) videoCache.set(clip.id, vid);
          else failedSources.add(clip.name);
        }
      })
    );
  }

  if (failedSources.size > 0) {
    videoCache.forEach((video) => {
      try {
        video.pause();
        video.removeAttribute('src');
        video.load();
      } catch {}
    });
    videoCache.clear();
    imageCache.clear();
    canvas.remove();
    const names = Array.from(failedSources).slice(0, 4).join(', ');
    const remaining = failedSources.size > 4 ? ` i ${failedSources.size - 4} kolejnych` : '';
    throw new Error(
      `Nie można odczytać materiałów potrzebnych do eksportu: ${names}${remaining}. Sprawdź pliki w Bibliotece i przywróć brakujące źródła.`
    );
  }

  const missingAudioTracks = project.audioTracks.filter(
    (track) => !track.muted && track.duration > 0 && !track.objectUrl
  );
  if (missingAudioTracks.length > 0) {
    videoCache.forEach((video) => {
      try {
        video.pause();
        video.removeAttribute('src');
        video.load();
      } catch {}
    });
    videoCache.clear();
    imageCache.clear();
    canvas.remove();
    const names = missingAudioTracks.slice(0, 3).map((track) => track.name).join(', ');
    throw new Error(
      `Nie można odczytać ścieżek audio: ${names}. Przywróć pliki audio w Bibliotece lub wczytaj projekt ponownie z Dysku Google.`
    );
  }

  if (options.signal?.aborted) {
    canvas.remove();
    throw new Error('Eksport został anulowany.');
  }

  // Mix BOTH native audio from video clips on timeline AND project music/voiceover tracks
  const activeVideoItemsWithAudio = sortedItems.filter((item) => {
    if (item.muted) return false;
    const clip = clipMap.get(item.clipId);
    return Boolean(clip && clip.type === 'video' && clip.hasAudio && clip.objectUrl);
  });
  const activeAudioTracks = project.audioTracks.filter((track) => !track.muted && track.duration > 0);
  const audioDecodeFailures: string[] = [];
  const shouldMixAudio = activeVideoItemsWithAudio.length > 0 || activeAudioTracks.length > 0;

  if (shouldMixAudio && typeof AudioContext === 'undefined') {
    videoCache.forEach((video) => {
      try {
        video.pause();
        video.removeAttribute('src');
        video.load();
      } catch {}
    });
    videoCache.clear();
    imageCache.clear();
    canvas.remove();
    throw new Error('Ta przeglądarka nie obsługuje miksowania audio wymaganego przez ten projekt.');
  }

  let audioCtx: AudioContext | null = null;
  const audioSources: AudioBufferSourceNode[] = [];
  const combinedTracks: MediaStreamTrack[] = [];
  let audioSetupFailure: string | null = null;

  const renderFps = options.fps;
  let videoStream: MediaStream;
  try {
    videoStream = canvas.captureStream(0);
  } catch {
    try {
      videoStream = canvas.captureStream(renderFps);
    } catch {
      audioSources.forEach((source) => {
        try { source.stop(); } catch {}
      });
      combinedTracks.forEach((track) => track.stop());
      videoCache.forEach((video) => {
        try {
          video.pause();
          video.removeAttribute('src');
          video.load();
        } catch {}
      });
      videoCache.clear();
      imageCache.clear();
      canvas.remove();
      throw new Error('Nie udało się uruchomić przechwytywania obrazu. Spróbuj niższej rozdzielczości lub innej przeglądarki.');
    }
  }
  const activeVideoTrack = videoStream.getVideoTracks()[0] as
    | (MediaStreamTrack & { requestFrame?: () => void })
    | undefined;
  videoStream.getVideoTracks().forEach((tr) => combinedTracks.push(tr));

  let hasMixedAudio = false;
  if (
    (activeVideoItemsWithAudio.length > 0 || activeAudioTracks.length > 0) &&
    typeof AudioContext !== 'undefined'
  ) {
    try {
      options.onProgress(8, 'Miksowanie dźwięku z filmów i ścieżek audio...');
      audioCtx = new AudioContext();
      if (audioCtx.state === 'suspended') {
        await audioCtx.resume().catch(() => {});
      }
      const dest = audioCtx.createMediaStreamDestination();
      const masterGain = audioCtx.createGain();
      masterGain.gain.value = Math.max(0, Math.min(1.5, project.settings.masterVolume ?? 0.9));
      masterGain.connect(dest);

      const decodedAudioCache = new Map<string, AudioBuffer | null>();
      const decodeUrl = async (url: string): Promise<AudioBuffer | null> => {
        if (decodedAudioCache.has(url)) return decodedAudioCache.get(url) || null;
        try {
          const resp = await fetch(url);
          const arrBuf = await resp.arrayBuffer();
          const audioBuf = await audioCtx!.decodeAudioData(arrBuf);
          decodedAudioCache.set(url, audioBuf);
          return audioBuf;
        } catch {
          decodedAudioCache.set(url, null);
          return null;
        }
      };

      // Decode all sources before the shared start point so large files do not drift out of sync.
      for (const item of activeVideoItemsWithAudio) {
        const clip = clipMap.get(item.clipId);
        if (clip?.objectUrl) {
          const buffer = await decodeUrl(clip.objectUrl);
          if (!buffer) audioDecodeFailures.push(`dźwięk wideo: ${clip.name}`);
        }
      }
      for (const track of activeAudioTracks) {
        const buffer = await decodeUrl(track.objectUrl);
        if (!buffer) audioDecodeFailures.push(track.name);
      }

      if (audioCtx.state !== 'running') {
        throw new Error('Przeglądarka nie uruchomiła miksera audio. Sprawdź uprawnienia i ponów eksport.');
      }
      const baseStartTime = audioCtx.currentTime + 0.15;

      // 1. Schedule native audio for every unmuted video clip on the timeline
      for (const item of activeVideoItemsWithAudio) {
        const clip = clipMap.get(item.clipId);
        if (!clip?.objectUrl) continue;
        const audioBuf = await decodeUrl(clip.objectUrl);
        if (!audioBuf) {
          if (clip.hasAudio) audioDecodeFailures.push(`dźwięk wideo: ${clip.name}`);
          continue;
        }

        try {
          const srcNode = audioCtx.createBufferSource();
          srcNode.buffer = audioBuf;
          const speed = Math.max(0.25, Math.min(4, item.speed || 1));
          srcNode.playbackRate.value = speed;

          const clipGain = audioCtx.createGain();
          clipGain.gain.value = Math.max(0, Math.min(1.5, item.volume ?? 1));
          srcNode.connect(clipGain);
          clipGain.connect(masterGain);

          const startOffset = Math.max(0, Math.min(audioBuf.duration - 0.05, item.sourceStart));
          const maxSpan = Math.min(
            audioBuf.duration - startOffset,
            item.duration * speed
          );
          if (maxSpan > 0.05) {
            srcNode.start(baseStartTime + item.timelineStart, startOffset, maxSpan);
            audioSources.push(srcNode);
            hasMixedAudio = true;
          }
        } catch {
          // Video might not have an audio stream or might fail decode
        }
      }

      // 2. Schedule music & voiceover tracks with fade-in/out and ducking
      const voiceovers = activeAudioTracks.filter((t) => t.trackType === 'voiceover');
      for (const track of activeAudioTracks) {
        const audioBuf = await decodeUrl(track.objectUrl);
        if (!audioBuf) {
          audioDecodeFailures.push(track.name);
          continue;
        }

        try {
          const srcNode = audioCtx.createBufferSource();
          srcNode.buffer = audioBuf;

          const trackGain = audioCtx.createGain();
          const baseVol = Math.max(0, Math.min(1.5, track.volume ?? 0.85));
          const startAt = baseStartTime + Math.max(0, track.timelineStart);
          const trackPlayDur = Math.min(
            audioBuf.duration,
            Math.max(0.1, track.duration),
            Math.max(0.1, totalDuration - track.timelineStart)
          );

          if (trackPlayDur <= 0.05) continue;
          trackGain.gain.setValueAtTime(baseVol, startAt);

          const fadeInDuration = track.fadeIn > 0.05
            ? Math.min(track.fadeIn, trackPlayDur * 0.4)
            : 0;
          const fadeOutDuration = track.fadeOut > 0.05
            ? Math.min(track.fadeOut, trackPlayDur * 0.4)
            : 0;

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
          audioSources.push(srcNode);
          hasMixedAudio = true;
        } catch {
          // Skip unreadable individual audio track
        }
      }

      if (hasMixedAudio) {
        dest.stream.getAudioTracks().forEach((tr) => combinedTracks.push(tr));
      } else {
        await audioCtx.close().catch(() => {});
        audioCtx = null;
      }
    } catch (error) {
      if (audioCtx) await audioCtx.close().catch(() => {});
      audioCtx = null;
      if (shouldMixAudio) {
        audioSetupFailure = error instanceof Error ? error.message : 'Nie udało się przygotować miksu audio.';
      }
    }
  }

  if (audioDecodeFailures.length > 0 || audioSetupFailure) {
    audioSources.forEach((source) => {
      try { source.stop(); } catch {}
    });
    if (audioCtx) await audioCtx.close().catch(() => {});
    combinedTracks.forEach((track) => track.stop());
    videoCache.forEach((video) => {
      try {
        video.pause();
        video.removeAttribute('src');
        video.load();
      } catch {}
    });
    videoCache.clear();
    imageCache.clear();
    canvas.remove();

    if (audioDecodeFailures.length > 0) {
      const names = Array.from(new Set(audioDecodeFailures)).slice(0, 3).join(', ');
      throw new Error(`Nie udało się odczytać dźwięku z: ${names}. Sprawdź kodek pliku audio/wideo i spróbuj ponownie.`);
    }
    throw new Error(audioSetupFailure || 'Nie udało się przygotować ścieżek audio.');
  }

  const finalStream = new MediaStream(combinedTracks);
  const { mimeType, ext } = pickSupportedMimeType(hasMixedAudio);
  const bitrateMap: Record<ExportQuality, number> = {
    standard: 4_000_000,
    high: 8_000_000,
    maximum: 16_000_000
  };
  const pixelScale = Math.max(1, (width * height) / (1920 * 1080));
  const rawBitrate = Math.round(bitrateMap[options.quality] * Math.min(3, pixelScale));
  const mobileCap = isCompactViewport || isLowMemoryDevice ? 14_000_000 : 48_000_000;
  const videoBitrate = Math.min(mobileCap, rawBitrate);

  const chunks: BlobPart[] = [];
  let recorder: MediaRecorder;
  try {
    recorder = new MediaRecorder(finalStream, {
      mimeType: MediaRecorder.isTypeSupported(mimeType) ? mimeType : undefined,
      videoBitsPerSecond: videoBitrate,
      ...(hasMixedAudio ? { audioBitsPerSecond: 128_000 } : {})
    });
  } catch {
    audioSources.forEach((source) => {
      try { source.stop(); } catch {}
    });
    if (audioCtx) await audioCtx.close().catch(() => {});
    combinedTracks.forEach((track) => track.stop());
    videoCache.forEach((video) => {
      video.pause();
      video.removeAttribute('src');
      video.load();
    });
    canvas.remove();
    throw new Error('Przeglądarka nie potrafi utworzyć pliku w wybranym formacie. Spróbuj profilu 720p / 30 FPS.');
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
    recorder.onstop = () => {
      resolve(new Blob(chunks, { type: actualMimeType }));
    };
    recorder.onerror = () => {
      reject(new Error('Błąd kodera wideo podczas zapisu strumienia.'));
    };
  });
  // The promise can also settle after an abort/error path that does not consume the Blob.
  void stopPromise.catch(() => {});

  let activePlayingVideoId: string | null = null;
  let lastPlayingClipItemId: string | null = null;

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
  };

  const drawFrameAt = async (t: number) => {
    ctx.save();
    ctx.fillStyle = '#090A0C';
    ctx.fillRect(0, 0, width, height);

    const activeItem =
      sortedItems.find((i) => t >= i.timelineStart && t < i.timelineStart + i.duration) ||
      sortedItems[sortedItems.length - 1];
    const clip = activeItem ? clipMap.get(activeItem.clipId) : undefined;

    if (activeItem && clip) {
      const itemOffset = Math.max(0, t - activeItem.timelineStart);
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
          const targetSourceTime = activeItem.sourceStart + itemOffset * speed;
          const switchedItem = lastPlayingClipItemId !== activeItem.id;

          if (switchedItem) {
            pauseActiveVideo();
            lastPlayingClipItemId = activeItem.id;
            activePlayingVideoId = clip.id;
            await seekVideo(vid, targetSourceTime, 650);
            vid.playbackRate = speed;
            vid.muted = true;
            if (vid.paused) {
              vid.play().catch(() => {});
            }
          } else {
            if (!vid.seeking && Math.abs(vid.currentTime - targetSourceTime) > 0.32) {
              await seekVideo(vid, targetSourceTime, 350);
            }
            if (vid.paused) {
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

      const trans = computeTransitionVisual(activeItem, t);
      if (trans.overlayColor) {
        ctx.fillStyle = trans.overlayColor.startsWith('radial') ? 'rgba(251,191,36,0.35)' : trans.overlayColor;
        ctx.fillRect(0, 0, width, height);
      }

      if (activeItem.titleCard?.enabled && itemOffset < activeItem.titleCard.duration) {
        ctx.fillStyle = activeItem.titleCard.backgroundColor || 'rgba(11,12,15,0.42)';
        ctx.fillRect(0, 0, width, height);
        ctx.fillStyle = '#ffffff';
        ctx.textAlign = 'center';
        ctx.font = `700 ${Math.round(height * 0.058)}px "Plus Jakarta Sans", sans-serif`;
        ctx.fillText(activeItem.titleCard.text, width / 2, height * 0.48, width * 0.88);
        if (activeItem.titleCard.subtitle) {
          ctx.fillStyle = '#D5D8DE';
          ctx.font = `500 ${Math.round(height * 0.026)}px "DM Sans", sans-serif`;
          ctx.fillText(activeItem.titleCard.subtitle, width / 2, height * 0.55, width * 0.88);
        }
      }

      if (
        activeItem.outroCard?.enabled &&
        itemOffset >= Math.max(0, activeItem.duration - activeItem.outroCard.duration)
      ) {
        ctx.fillStyle = activeItem.outroCard.backgroundColor || 'rgba(11,12,15,0.68)';
        ctx.fillRect(0, 0, width, height);
        ctx.fillStyle = '#ffffff';
        ctx.textAlign = 'center';
        ctx.font = `700 ${Math.round(height * 0.055)}px "Plus Jakarta Sans", sans-serif`;
        ctx.fillText(activeItem.outroCard.text, width / 2, height * 0.48, width * 0.88);
        if (activeItem.outroCard.subtitle) {
          ctx.fillStyle = '#D5D8DE';
          ctx.font = `500 ${Math.round(height * 0.025)}px "DM Sans", sans-serif`;
          ctx.fillText(activeItem.outroCard.subtitle, width / 2, height * 0.55, width * 0.88);
        }
      }
    }

    if (options.includeSubtitles) {
      const activeSubs = project.textLayers.filter(
        (tl) => t >= tl.timelineStart && t < tl.timelineStart + tl.duration
      );
      const maxChars = width < height ? 26 : 42;
      for (const sub of activeSubs) {
        const fontPx = Math.round(Math.min(width, height) * 0.036);
        const lineHeight = Math.round(fontPx * 1.32);
        const lines = wrapSubtitleLines(sub.text, maxChars);
        if (lines.length === 0) continue;

        ctx.font = `600 ${fontPx}px "DM Sans", sans-serif`;
        ctx.textAlign = 'center';
        const maxLineW = Math.max(...lines.map((l) => ctx.measureText(l).width));
        const padX = Math.round(fontPx * 0.72);
        const padY = Math.round(fontPx * 0.45);
        const boxW = Math.min(width * 0.9, maxLineW + padX * 2);
        const boxH = lines.length * lineHeight + padY * 1.6;
        const cy = Math.round(height * sub.positionY);

        ctx.fillStyle = sub.backgroundColor || 'rgba(11, 12, 14, 0.78)';
        ctx.beginPath();
        ctx.roundRect((width - boxW) / 2, cy - boxH / 2, boxW, boxH, 10);
        ctx.fill();

        if (sub.style === 'karaoke') {
          ctx.strokeStyle = 'rgba(213, 216, 222, 0.65)';
          ctx.lineWidth = 2;
          ctx.stroke();
        }

        ctx.fillStyle = sub.color || '#ffffff';
        lines.forEach((line, idx) => {
          const ly = cy - boxH / 2 + padY * 0.8 + fontPx + idx * lineHeight;
          ctx.fillText(line, width / 2, ly, width * 0.86);
        });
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
      ctx.fillStyle = 'rgba(255, 255, 255, 0.52)';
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
    await drawFrameAt(0);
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
          await new Promise((r) => setTimeout(r, 50));
          activeVideoTrack?.requestFrame?.();
        }
      })()
    ]);
    await new Promise((r) => setTimeout(r, 40));
    options.onProgress(12, `Renderowanie wideo (${renderFps} FPS)...`);

    const frameIntervalMs = getRenderFrameIntervalMs(renderFps);
    const renderStartWall = performance.now();
    let lastTickWall = renderStartWall;
    let simTime = 0;

    while (true) {
      if (options.signal?.aborted) {
        if (recorder.state === 'recording') recorder.stop();
        throw new Error('Eksport został anulowany.');
      }

      const now = performance.now();
      const rawStepSec = Math.max(0, (now - lastTickWall) / 1000);
      lastTickWall = now;

      if (hasMixedAudio) {
        simTime = Math.min(totalDuration, (now - renderStartWall) / 1000);
      } else {
        // Without an active real-time WebAudio stream, prevent single-frame encoder/GC stalls
        // from skipping an entire short timeline in one jump.
        const maxStepSec = Math.max(frameIntervalMs / 1000, 0.25);
        simTime = Math.min(totalDuration, simTime + Math.min(rawStepSec, maxStepSec));
      }

      await drawFrameAt(simTime);
      activeVideoTrack?.requestFrame?.();

      const pct = Math.min(96, Math.round(12 + (simTime / totalDuration) * 84));
      options.onProgress(
        pct,
        `Renderowanie ${renderFps} FPS · ${simTime.toFixed(1)}s / ${totalDuration.toFixed(1)}s`
      );

      if (simTime >= totalDuration) break;
      await new Promise((r) =>
        setTimeout(r, Math.min(frameIntervalMs, Math.max(8, (totalDuration - simTime) * 1000 + 8)))
      );
    }

    pauseActiveVideo();
    activeVideoTrack?.requestFrame?.();
    await new Promise((r) => setTimeout(r, chunks.length === 0 ? 220 : Math.max(80, frameIntervalMs)));
    options.onProgress(98, 'Finalizacja pliku wideo...');
    if (recorder.state === 'recording') {
      try {
        recorder.requestData();
      } catch {
        // requestData is optional
      }
      recorder.stop();
    }
    const blob = await stopPromise;
    if (blob.size === 0) {
      throw new Error('Wyrenderowany plik wideo jest pusty. Spróbuj ponownie lub wybierz profil 720p / 30 FPS.');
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
      height
    };
  } finally {
    if (recorder.state === 'recording') {
      try { recorder.stop(); } catch {}
    }
    pauseActiveVideo();
    audioSources.forEach((src) => {
      try {
        src.stop();
      } catch {}
    });
    if (audioCtx) {
      await audioCtx.close().catch(() => {});
    }
    combinedTracks.forEach((track) => track.stop());
    videoCache.forEach((video) => {
      try {
        video.pause();
        video.removeAttribute('src');
        video.load();
      } catch {}
    });
    videoCache.clear();
    imageCache.clear();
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
