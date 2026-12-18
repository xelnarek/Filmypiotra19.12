import type {
  AspectRatioMode,
  ColorAdjustments,
  ColorGradePreset,
  FitMode,
  KenBurnsPreset,
  LetterboxMode,
  MediaClip,
  ProjectState,
  SubtitleStyle,
  TimelineItem,
  TitleEntranceStyle,
  TransitionType
} from '../types/project';
import { COLOR_GRADE_PRESETS, resequenceTimelineItems, roundTime } from './timelineEngine.ts';

export type SmartMontagePacing = 'dynamic' | 'balanced' | 'calm' | 'vlog';

export interface SmartMontageFrame {
  label: string;
  mimeType: string;
  dataBase64: string;
}

export interface SmartMontageClipInput {
  id: string;
  name: string;
  type: 'video' | 'image';
  duration: number;
  width: number;
  height: number;
  orientation: 'landscape' | 'portrait' | 'square';
  hasAudio: boolean;
  frames?: SmartMontageFrame[];
}

export interface SmartMontageClipPlan {
  clipId: string;
  sourceStart: number;
  sourceEnd: number;
  speed: number;
  transitionIn: TransitionType;
  transitionDuration: number;
  kenBurns: KenBurnsPreset;
  reason?: string;
}

export interface SmartMontageCardPlan {
  enabled: boolean;
  text: string;
  subtitle?: string;
  duration: number;
  animation: TitleEntranceStyle;
}

export interface SmartMontagePlan {
  summary: string;
  aspectRatio: AspectRatioMode;
  fitMode: FitMode;
  letterbox: LetterboxMode;
  colorPreset: ColorGradePreset;
  colorAdjustments?: Partial<ColorAdjustments>;
  subtitleStyle: SubtitleStyle;
  introCard: SmartMontageCardPlan;
  outroCard: SmartMontageCardPlan;
  clips: SmartMontageClipPlan[];
}

export interface SmartMontageApplyToggles {
  applyOrderAndCuts: boolean;
  applyTransitions: boolean;
  applyCards: boolean;
  applyColorAndFormat: boolean;
}

const VALID_ASPECTS = new Set<AspectRatioMode>(['16:9', '9:16', '1:1', '4:3']);
const VALID_FITS = new Set<FitMode>(['fit', 'fill', 'blur']);
const VALID_LETTERBOX = new Set<LetterboxMode>(['none', '1.85:1', '2.39:1']);
const VALID_TRANSITIONS = new Set<TransitionType>([
  'cut',
  'fade',
  'dissolve',
  'dip_black',
  'dip_white',
  'light_leak'
]);
const VALID_KEN_BURNS = new Set<KenBurnsPreset>(['none', 'zoom_in', 'zoom_out', 'pan_left', 'pan_right']);
const VALID_COLOR_PRESETS = new Set<ColorGradePreset>([
  'none',
  'cinematic_warm',
  'teal_orange',
  'beauty_glow',
  'nordic_frost',
  'vintage_35mm',
  'moody_noir',
  'vibrant_pop'
]);
const VALID_SUB_STYLES = new Set<SubtitleStyle>(['standard', 'cinematic', 'karaoke', 'minimal']);
const VALID_CARD_ANIM = new Set<TitleEntranceStyle>([
  'none',
  'fade_in',
  'slide_up',
  'typewriter',
  'pop_scale',
  'zoom_fade'
]);

function clamp(value: unknown, min: number, max: number, fallback: number): number {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, num));
}

function asCleanText(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

/**
 * Validates and clamps an untrusted AI montage plan JSON payload against real clips.
 * Guarantees safe durations, valid transitions, existing clip IDs, and bounded adjustments.
 */
export function sanitizeSmartMontagePlan(
  raw: unknown,
  clips: Array<Pick<MediaClip, 'id' | 'type' | 'duration'>>,
  fallbackAspect: AspectRatioMode = '16:9'
): SmartMontagePlan {
  const clipById = new Map(clips.map((c) => [c.id, c]));
  const src = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};

  const aspectRatio: AspectRatioMode = VALID_ASPECTS.has(src.aspectRatio as AspectRatioMode)
    ? (src.aspectRatio as AspectRatioMode)
    : fallbackAspect;
  const fitMode: FitMode = VALID_FITS.has(src.fitMode as FitMode)
    ? (src.fitMode as FitMode)
    : aspectRatio === '9:16'
      ? 'fill'
      : 'fit';
  const letterbox: LetterboxMode = VALID_LETTERBOX.has(src.letterbox as LetterboxMode)
    ? (src.letterbox as LetterboxMode)
    : 'none';
  const colorPreset: ColorGradePreset = VALID_COLOR_PRESETS.has(src.colorPreset as ColorGradePreset)
    ? (src.colorPreset as ColorGradePreset)
    : 'none';
  const subtitleStyle: SubtitleStyle = VALID_SUB_STYLES.has(src.subtitleStyle as SubtitleStyle)
    ? (src.subtitleStyle as SubtitleStyle)
    : 'cinematic';

  const rawAdj =
    src.colorAdjustments && typeof src.colorAdjustments === 'object'
      ? (src.colorAdjustments as Record<string, unknown>)
      : null;
  const colorAdjustments: Partial<ColorAdjustments> | undefined = rawAdj
    ? {
        brightness: Math.round(clamp(rawAdj.brightness, 70, 130, 100)),
        contrast: Math.round(clamp(rawAdj.contrast, 70, 140, 100)),
        saturation: Math.round(clamp(rawAdj.saturation, 0, 170, 100)),
        warmth: Math.round(clamp(rawAdj.warmth, -35, 35, 0)),
        vignette: Math.round(clamp(rawAdj.vignette, 0, 60, 0)),
        glow: Math.round(clamp(rawAdj.glow, 0, 50, 0))
      }
    : undefined;

  const parseCard = (rawCard: unknown, defaultAnim: TitleEntranceStyle): SmartMontageCardPlan => {
    const obj = rawCard && typeof rawCard === 'object' ? (rawCard as Record<string, unknown>) : {};
    const text = asCleanText(obj.text, 80);
    const subtitle = asCleanText(obj.subtitle, 100);
    const enabled = Boolean(obj.enabled) && text.length > 0;
    return {
      enabled,
      text,
      subtitle: subtitle || undefined,
      duration: roundTime(clamp(obj.duration, 1.2, 6, 2.6)),
      animation: VALID_CARD_ANIM.has(obj.animation as TitleEntranceStyle)
        ? (obj.animation as TitleEntranceStyle)
        : defaultAnim
    };
  };

  const rawClips = Array.isArray(src.clips) ? src.clips : [];
  const plannedClips: SmartMontageClipPlan[] = [];
  for (const entry of rawClips) {
    if (!entry || typeof entry !== 'object') continue;
    const item = entry as Record<string, unknown>;
    const clipId = typeof item.clipId === 'string' ? item.clipId : '';
    const clip = clipById.get(clipId);
    if (!clip) continue;

    const maxDur = clip.type === 'image' ? 12 : Math.max(0.5, clip.duration || 3);
    const speed = clip.type === 'image' ? 1 : roundTime(clamp(item.speed, 0.5, 2.0, 1));
    let sourceStart = clip.type === 'image' ? 0 : roundTime(clamp(item.sourceStart, 0, Math.max(0, maxDur - 0.5), 0));
    const defaultEnd = clip.type === 'image' ? Math.min(4, maxDur) : Math.min(maxDur, sourceStart + 6);
    let sourceEnd = roundTime(clamp(item.sourceEnd, sourceStart + 0.5, maxDur, defaultEnd));
    if (sourceEnd - sourceStart < 0.5) {
      sourceStart = Math.max(0, maxDur - 0.5);
      sourceEnd = maxDur;
    }

    const isFirst = plannedClips.length === 0;
    const rawTrans = item.transitionIn as TransitionType;
    const transitionIn: TransitionType =
      !isFirst && VALID_TRANSITIONS.has(rawTrans) ? rawTrans : 'cut';
    const maxTransDur = Math.min(1.5, ((sourceEnd - sourceStart) / speed) * 0.45);
    const transitionDuration =
      transitionIn === 'cut' ? 0.5 : roundTime(clamp(item.transitionDuration, 0.25, Math.max(0.25, maxTransDur), 0.5));
    const kenBurns: KenBurnsPreset =
      clip.type === 'image' && VALID_KEN_BURNS.has(item.kenBurns as KenBurnsPreset)
        ? (item.kenBurns as KenBurnsPreset)
        : clip.type === 'image'
          ? 'zoom_in'
          : 'none';

    plannedClips.push({
      clipId,
      sourceStart,
      sourceEnd,
      speed,
      transitionIn,
      transitionDuration,
      kenBurns,
      reason: asCleanText(item.reason, 120) || undefined
    });
  }

  // Fallback to all provided clips in original order if model returned empty array
  if (plannedClips.length === 0) {
    clips.forEach((clip, idx) => {
      const end = clip.type === 'image' ? 3.5 : Math.max(0.5, Math.min(clip.duration || 3.5, 10));
      plannedClips.push({
        clipId: clip.id,
        sourceStart: 0,
        sourceEnd: roundTime(end),
        speed: 1,
        transitionIn: idx === 0 ? 'cut' : 'dissolve',
        transitionDuration: 0.45,
        kenBurns: clip.type === 'image' ? 'zoom_in' : 'none'
      });
    });
  }

  return {
    summary: asCleanText(src.summary, 240) || 'Propozycja automatycznego montażu dopasowana do Twoich klipów.',
    aspectRatio,
    fitMode,
    letterbox,
    colorPreset,
    colorAdjustments,
    subtitleStyle,
    introCard: parseCard(src.introCard, 'fade_in'),
    outroCard: parseCard(src.outroCard, 'fade_in'),
    clips: plannedClips
  };
}

/**
 * Computes total planned duration in seconds across all planned clips.
 */
export function getSmartMontagePlannedDuration(plan: SmartMontagePlan): number {
  return roundTime(
    plan.clips.reduce((sum, item) => {
      const speed = Math.max(0.25, item.speed || 1);
      return sum + Math.max(0.2, (item.sourceEnd - item.sourceStart) / speed);
    }, 0)
  );
}

/**
 * Applies a validated SmartMontagePlan onto a ProjectState immutably (safe for Undo/Redo).
 */
export function applySmartMontagePlan(
  project: ProjectState,
  plan: SmartMontagePlan,
  toggles: SmartMontageApplyToggles
): ProjectState {
  const clipMap = new Map(project.mediaLibrary.map((c) => [c.id, c]));
  const baseFit: FitMode = toggles.applyColorAndFormat ? plan.fitMode : project.settings.fitMode;

  let nextItems: TimelineItem[] = [];
  if (toggles.applyOrderAndCuts) {
    nextItems = plan.clips
      .filter((p) => clipMap.has(p.clipId))
      .map((p, idx) => {
        const dur = roundTime(Math.max(0.25, (p.sourceEnd - p.sourceStart) / Math.max(0.25, p.speed || 1)));
        const existing = project.timelineItems.find((it) => it.clipId === p.clipId);
        return {
          id: existing ? existing.id : `ti_ai_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 5)}`,
          clipId: p.clipId,
          trackId: 'v1',
          sourceStart: p.sourceStart,
          sourceEnd: p.sourceEnd,
          timelineStart: 0,
          duration: dur,
          speed: p.speed || 1,
          volume: existing?.volume ?? 1,
          muted: existing?.muted ?? false,
          fitMode: baseFit,
          scale: existing?.scale ?? 1,
          panX: existing?.panX,
          panY: existing?.panY,
          kenBurns: p.kenBurns,
          rotation: existing?.rotation ?? 0,
          transitionIn: toggles.applyTransitions ? (idx === 0 ? 'cut' : p.transitionIn) : existing?.transitionIn ?? 'cut',
          transitionOut: existing?.transitionOut ?? 'cut',
          transitionDuration: toggles.applyTransitions ? p.transitionDuration : existing?.transitionDuration ?? 0.5,
          colorAdjustments: existing?.colorAdjustments,
          titleCard: undefined,
          outroCard: undefined
        };
      });
    // Ensure unique IDs in case AI reused the same clip twice
    const seen = new Set<string>();
    nextItems = nextItems.map((item, idx) => {
      if (!seen.has(item.id)) {
        seen.add(item.id);
        return item;
      }
      const uniqueId = `ti_ai_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 6)}`;
      seen.add(uniqueId);
      return { ...item, id: uniqueId };
    });
  } else {
    nextItems = project.timelineItems.map((item, idx) => {
      const planned = plan.clips[idx] || plan.clips.find((p) => p.clipId === item.clipId);
      return {
        ...item,
        fitMode: toggles.applyColorAndFormat ? plan.fitMode : item.fitMode,
        transitionIn:
          toggles.applyTransitions && planned
            ? idx === 0
              ? 'cut'
              : planned.transitionIn
            : item.transitionIn,
        transitionDuration:
          toggles.applyTransitions && planned ? planned.transitionDuration : item.transitionDuration
      };
    });
  }

  nextItems = resequenceTimelineItems(nextItems, true);

  if (toggles.applyCards && nextItems.length > 0) {
    if (plan.introCard.enabled && plan.introCard.text) {
      const first = nextItems[0];
      nextItems[0] = {
        ...first,
        titleCard: {
          enabled: true,
          text: plan.introCard.text,
          subtitle: plan.introCard.subtitle,
          duration: Math.min(plan.introCard.duration, Math.max(0.8, first.duration * 0.85)),
          backgroundColor: 'rgba(11, 12, 14, 0.72)',
          animation: plan.introCard.animation
        }
      };
    }
    if (plan.outroCard.enabled && plan.outroCard.text) {
      const lastIdx = nextItems.length - 1;
      const last = nextItems[lastIdx];
      nextItems[lastIdx] = {
        ...last,
        outroCard: {
          enabled: true,
          text: plan.outroCard.text,
          subtitle: plan.outroCard.subtitle,
          duration: Math.min(plan.outroCard.duration, Math.max(0.8, last.duration * 0.85)),
          backgroundColor: 'rgba(11, 12, 14, 0.76)',
          animation: plan.outroCard.animation
        }
      };
    }
  }

  let nextSettings = project.settings;
  if (toggles.applyColorAndFormat) {
    const presetObj = COLOR_GRADE_PRESETS[plan.colorPreset] || COLOR_GRADE_PRESETS.none;
    nextSettings = {
      ...project.settings,
      aspectRatio: plan.aspectRatio,
      fitMode: plan.fitMode,
      letterbox: plan.letterbox,
      colorPreset: plan.colorPreset,
      colorGrade: {
        ...presetObj.adjustments,
        ...(plan.colorAdjustments && plan.colorPreset === 'none' ? plan.colorAdjustments : {})
      }
    };
  }

  return {
    ...project,
    settings: nextSettings,
    timelineItems: nextItems
  };
}

/**
 * Browser helper: extracts lightweight JPEG keyframes (max 384px wide) from selected clips
 * so mobile devices never have to upload massive raw video files for AI montage planning.
 */
export async function extractClipKeyframes(
  clip: MediaClip,
  maxWidth = 384
): Promise<SmartMontageFrame[]> {
  if (typeof document === 'undefined') return [];

  const drawDataUrlToFrame = (dataUrl: string, label: string): SmartMontageFrame | null => {
    const comma = dataUrl.indexOf(',');
    if (comma < 0) return null;
    const base64 = dataUrl.slice(comma + 1);
    if (base64.length < 24) return null;
    return { label, mimeType: 'image/jpeg', dataBase64: base64 };
  };

  const downscaleImageUrl = async (url: string, label: string): Promise<SmartMontageFrame | null> => {
    return new Promise((resolve) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      const timer = window.setTimeout(() => resolve(null), 3500);
      img.onload = () => {
        window.clearTimeout(timer);
        try {
          const scale = Math.min(1, maxWidth / Math.max(1, img.naturalWidth || maxWidth));
          const w = Math.max(64, Math.round((img.naturalWidth || maxWidth) * scale));
          const h = Math.max(64, Math.round((img.naturalHeight || maxWidth) * scale));
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            resolve(null);
            return;
          }
          ctx.drawImage(img, 0, 0, w, h);
          resolve(drawDataUrlToFrame(canvas.toDataURL('image/jpeg', 0.65), label));
        } catch {
          resolve(null);
        }
      };
      img.onerror = () => {
        window.clearTimeout(timer);
        resolve(null);
      };
      img.src = url;
    });
  };

  if (clip.type === 'image') {
    const src = clip.thumbnailUrl || clip.objectUrl;
    if (!src) return [];
    const frame = await downscaleImageUrl(src, 'zdjęcie');
    return frame ? [frame] : [];
  }

  const videoUrl = clip.objectUrl;
  if (!videoUrl || clip.duration <= 0) {
    if (clip.thumbnailUrl) {
      const frame = await downscaleImageUrl(clip.thumbnailUrl, 'miniatura');
      return frame ? [frame] : [];
    }
    return [];
  }

  const timestamps =
    clip.duration >= 6
      ? [clip.duration * 0.12, clip.duration * 0.5, clip.duration * 0.85]
      : [clip.duration * 0.25, clip.duration * 0.75];

  return new Promise((resolve) => {
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';
    video.crossOrigin = 'anonymous';
    const frames: SmartMontageFrame[] = [];
    let settled = false;

    const cleanup = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(hardTimer);
      video.removeAttribute('src');
      video.load();
    };

    const hardTimer = window.setTimeout(() => {
      cleanup();
      resolve(frames);
    }, 6500);

    const grabAt = (timeSec: number): Promise<SmartMontageFrame | null> =>
      new Promise((res) => {
        const onSeeked = () => {
          video.removeEventListener('seeked', onSeeked);
          try {
            const vw = video.videoWidth || clip.width || maxWidth;
            const vh = video.videoHeight || clip.height || Math.round((maxWidth * 9) / 16);
            const scale = Math.min(1, maxWidth / Math.max(1, vw));
            const canvas = document.createElement('canvas');
            canvas.width = Math.max(64, Math.round(vw * scale));
            canvas.height = Math.max(64, Math.round(vh * scale));
            const ctx = canvas.getContext('2d');
            if (!ctx) {
              res(null);
              return;
            }
            ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
            res(drawDataUrlToFrame(canvas.toDataURL('image/jpeg', 0.62), `${timeSec.toFixed(1)}s`));
          } catch {
            res(null);
          }
        };
        const t = window.setTimeout(() => {
          video.removeEventListener('seeked', onSeeked);
          res(null);
        }, 2000);
        video.addEventListener(
          'seeked',
          () => {
            window.clearTimeout(t);
            onSeeked();
          },
          { once: true }
        );
        try {
          video.currentTime = Math.max(0, Math.min(Math.max(0, clip.duration - 0.05), timeSec));
        } catch {
          window.clearTimeout(t);
          res(null);
        }
      });

    video.onloadeddata = async () => {
      for (const ts of timestamps) {
        const frame = await grabAt(ts);
        if (frame) frames.push(frame);
      }
      cleanup();
      resolve(frames);
    };

    video.onerror = async () => {
      cleanup();
      if (clip.thumbnailUrl) {
        const fb = await downscaleImageUrl(clip.thumbnailUrl, 'miniatura');
        resolve(fb ? [fb] : []);
      } else {
        resolve([]);
      }
    };

    video.src = videoUrl;
  });
}
