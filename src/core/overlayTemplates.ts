import type {
  CardOverlay,
  CardTemplateStyle,
  LowerThirdVariant,
  OverlayAnimation,
  OverlayItem,
  TitleEntranceStyle
} from '../types/project.ts';

export interface TitleCardTemplatePreset {
  id: string;
  name: string;
  description: string;
  templateStyle: CardTemplateStyle;
  animation: TitleEntranceStyle;
  backgroundColor: string;
  accentColor: string;
  defaultIntroText: string;
  defaultIntroSubtitle: string;
  defaultOutroText: string;
  defaultOutroSubtitle: string;
}

export const TITLE_CARD_TEMPLATES: TitleCardTemplatePreset[] = [
  {
    id: 'tpl_card_cinema_bar',
    name: 'Kinowy Zwiastun',
    description: 'Linia akcentu i płynne wejście z głębi',
    templateStyle: 'cinema_bar',
    animation: 'zoom_fade',
    backgroundColor: 'rgba(11, 13, 18, 0.78)',
    accentColor: '#00C2CB',
    defaultIntroText: 'Rozdział Pierwszy',
    defaultIntroSubtitle: 'Filmowa opowieść w 4K',
    defaultOutroText: 'Dziękujemy za obejrzenie',
    defaultOutroSubtitle: 'Do zobaczenia w kolejnym odcinku'
  },
  {
    id: 'tpl_card_editorial',
    name: 'Karta Edytorska',
    description: 'Elegancka ramka z subtelnym wysunięciem',
    templateStyle: 'editorial_card',
    animation: 'slide_up',
    backgroundColor: 'rgba(14, 17, 23, 0.84)',
    accentColor: '#38BDF8',
    defaultIntroText: 'Tytuł materiału',
    defaultIntroSubtitle: 'Kluczowe momenty i podsumowanie',
    defaultOutroText: 'Koniec materiału',
    defaultOutroSubtitle: 'Zostaw komentarz i obserwuj'
  },
  {
    id: 'tpl_card_neon_burst',
    name: 'Dynamiczny Vlog',
    description: 'Mocne pojawienie ze skalą i paskiem koloru',
    templateStyle: 'neon_burst',
    animation: 'pop_scale',
    backgroundColor: 'rgba(9, 12, 18, 0.74)',
    accentColor: '#2DD4DF',
    defaultIntroText: 'ZACZYNAMY!',
    defaultIntroSubtitle: 'Najlepsze ujęcia z dziś',
    defaultOutroText: 'SUBSKRYBUJ KANAŁ',
    defaultOutroSubtitle: 'Nowy film w każdą niedzielę'
  },
  {
    id: 'tpl_card_typewriter',
    name: 'Maszynowy Minimal',
    description: 'Litera po literze w czystym stylu dokumentalnym',
    templateStyle: 'minimal',
    animation: 'typewriter',
    backgroundColor: 'rgba(10, 11, 14, 0.72)',
    accentColor: '#E5E9F0',
    defaultIntroText: 'Dzień 01 · Warszawa',
    defaultIntroSubtitle: 'Kronika podróży',
    defaultOutroText: 'Ciąg dalszy nastąpi...',
    defaultOutroSubtitle: 'Kapi-Studio'
  }
];

export interface LowerThirdPreset {
  id: string;
  name: string;
  description: string;
  variant: LowerThirdVariant;
  defaultTitle: string;
  defaultSubtitle: string;
  accentColor: string;
  animation: OverlayAnimation;
}

export const LOWER_THIRD_PRESETS: LowerThirdPreset[] = [
  {
    id: 'lt_modern_bar',
    name: 'Belka Prowadzącego',
    description: 'Ciemna belka z pionową linią akcentu',
    variant: 'modern_bar',
    defaultTitle: 'Piotr Kowalski',
    defaultSubtitle: 'Twórca wideo · Montaż',
    accentColor: '#00C2CB',
    animation: 'slide_left'
  },
  {
    id: 'lt_glass_pill',
    name: 'Karta Lokalizacji',
    description: 'Zaokrąglony panel dla miejsca lub tematu',
    variant: 'glass_pill',
    defaultTitle: 'Tatry Wysokie',
    defaultSubtitle: 'Wschód słońca · 2155 m n.p.m.',
    accentColor: '#38BDF8',
    animation: 'slide_up'
  },
  {
    id: 'lt_editorial_tag',
    name: 'Podpis Rozdziału',
    description: 'Minimalistyczny dwuliniowy opis sceny',
    variant: 'editorial_tag',
    defaultTitle: 'Krok 1: Kadrowanie',
    defaultSubtitle: 'Ustawienie ujęcia przed cięciem',
    accentColor: '#F59E0B',
    animation: 'fade'
  }
];

export interface StickerPreset {
  id: string;
  name: string;
  label: string;
  bgColor: string;
  textColor: string;
  accentColor: string;
  defaultWidthPct: number;
}

export const STICKER_PRESETS: StickerPreset[] = [
  {
    id: 'rec_badge',
    name: 'REC',
    label: 'REC',
    bgColor: 'rgba(15, 18, 24, 0.88)',
    textColor: '#FFFFFF',
    accentColor: '#EF4444',
    defaultWidthPct: 0.16
  },
  {
    id: 'new_drop',
    name: 'NOWOŚĆ',
    label: 'NOWOŚĆ',
    bgColor: '#00C2CB',
    textColor: '#071618',
    accentColor: '#FFFFFF',
    defaultWidthPct: 0.18
  },
  {
    id: 'pro_tip',
    name: 'WSKAZÓWKA',
    label: 'WSKAZÓWKA',
    bgColor: 'rgba(20, 24, 32, 0.9)',
    textColor: '#F8FAFC',
    accentColor: '#F59E0B',
    defaultWidthPct: 0.22
  },
  {
    id: 'arrow_callout',
    name: 'SPRAWDŹ',
    label: 'SPRAWDŹ',
    bgColor: 'rgba(16, 22, 30, 0.9)',
    textColor: '#2DD4DF',
    accentColor: '#00C2CB',
    defaultWidthPct: 0.2
  },
  {
    id: 'star_rating',
    name: 'POLECAM',
    label: 'POLECAM 5/5',
    bgColor: 'rgba(17, 20, 26, 0.9)',
    textColor: '#FDE68A',
    accentColor: '#F59E0B',
    defaultWidthPct: 0.23
  },
  {
    id: 'subscribe_cta',
    name: 'SUBSKRYBUJ',
    label: 'SUBSKRYBUJ',
    bgColor: '#DC2626',
    textColor: '#FFFFFF',
    accentColor: '#FFFFFF',
    defaultWidthPct: 0.24
  }
];

export interface CardAnimationMetrics {
  opacity: number;
  translateYPct: number;
  scale: number;
  visibleCharsCount: number;
  accentLineProgress: number;
}

/**
 * Pure animation math shared between React live preview and Canvas2D video export
 * for animated intro/outro cards (including typewriter reveal & template entrance curves).
 */
export function computeCardAnimationState(
  card: Pick<CardOverlay, 'text' | 'animation' | 'duration'>,
  elapsedSec: number
): CardAnimationMetrics {
  const dur = Math.max(0.4, card.duration || 2);
  const t = Math.max(0, Math.min(dur, elapsedSec));
  const enterRatio = Math.min(1, t / Math.min(0.45, dur * 0.4));
  const easeOut = 1 - Math.pow(1 - enterRatio, 3);
  const exitRatio = Math.min(1, Math.max(0, dur - t) / Math.min(0.28, dur * 0.3));
  const opacity = Math.max(0, Math.min(1, Math.min(easeOut, exitRatio)));

  const anim = card.animation || 'fade_in';
  let translateYPct = 0;
  let scale = 1;

  if (anim === 'slide_up') {
    translateYPct = (1 - easeOut) * 6;
  } else if (anim === 'pop_scale') {
    scale = 0.84 + easeOut * 0.16;
  } else if (anim === 'zoom_fade') {
    scale = 1.07 - easeOut * 0.07;
  }

  const fullTextLen = (card.text || '').length;
  const visibleCharsCount =
    anim === 'typewriter'
      ? Math.max(1, Math.min(fullTextLen, Math.ceil(Math.min(1, t / Math.min(dur * 0.65, 1.8)) * fullTextLen)))
      : fullTextLen;

  return {
    opacity: Math.round(opacity * 1000) / 1000,
    translateYPct: Math.round(translateYPct * 1000) / 1000,
    scale: Math.round(scale * 10000) / 10000,
    visibleCharsCount,
    accentLineProgress: Math.round(easeOut * 1000) / 1000
  };
}

export interface OverlayVisualState {
  opacity: number;
  translateXPct: number;
  translateYPct: number;
  scale: number;
}

/**
 * Pure entrance/exit envelope for V2 overlays (PiP, B-roll, lower-thirds, stickers).
 */
export function computeOverlayVisualState(
  overlay: Pick<OverlayItem, 'opacity' | 'animation' | 'duration'>,
  elapsedSec: number
): OverlayVisualState {
  const dur = Math.max(0.2, overlay.duration || 3);
  const t = Math.max(0, Math.min(dur, elapsedSec));
  const baseOpacity = Math.max(0.1, Math.min(1, overlay.opacity ?? 1));

  if (overlay.animation === 'none') {
    return { opacity: baseOpacity, translateXPct: 0, translateYPct: 0, scale: 1 };
  }

  const enterDur = Math.min(0.32, dur * 0.3);
  const exitDur = Math.min(0.22, dur * 0.25);
  const enterRatio = Math.min(1, t / Math.max(0.05, enterDur));
  const easeOut = 1 - Math.pow(1 - enterRatio, 3);
  const exitRatio = Math.min(1, Math.max(0, dur - t) / Math.max(0.05, exitDur));
  const opacity = baseOpacity * Math.min(easeOut, exitRatio);

  let translateXPct = 0;
  let translateYPct = 0;
  let scale = 1;

  if (overlay.animation === 'slide_up') {
    translateYPct = (1 - easeOut) * 14;
  } else if (overlay.animation === 'slide_left') {
    translateXPct = -(1 - easeOut) * 14;
  } else if (overlay.animation === 'pop') {
    scale = 0.78 + easeOut * 0.22;
  }

  return {
    opacity: Math.round(opacity * 1000) / 1000,
    translateXPct: Math.round(translateXPct * 1000) / 1000,
    translateYPct: Math.round(translateYPct * 1000) / 1000,
    scale: Math.round(scale * 10000) / 10000
  };
}

export function createCardOverlayFromTemplate(
  preset: TitleCardTemplatePreset,
  mode: 'intro' | 'outro',
  customText?: string,
  customSubtitle?: string,
  durationSec = 2.5
): CardOverlay {
  return {
    enabled: true,
    text:
      customText?.trim() ||
      (mode === 'intro' ? preset.defaultIntroText : preset.defaultOutroText),
    subtitle:
      customSubtitle?.trim() ||
      (mode === 'intro' ? preset.defaultIntroSubtitle : preset.defaultOutroSubtitle),
    duration: Math.max(0.5, Math.min(15, durationSec)),
    backgroundColor: preset.backgroundColor,
    accentColor: preset.accentColor,
    animation: preset.animation,
    templateStyle: preset.templateStyle
  };
}
