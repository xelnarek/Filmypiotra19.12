import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applySmartMontagePlan,
  generateLocalSmartMontagePlan,
  getSmartMontagePlannedDuration,
  sanitizeSmartMontagePlan
} from './smartMontage.ts';
import { createEmptyProject } from './demoProject.ts';
import type { MediaClip } from '../types/project.ts';

function makeClip(overrides: Partial<MediaClip> & Pick<MediaClip, 'id' | 'type' | 'duration'>): MediaClip {
  return {
    name: `${overrides.id}.mp4`,
    width: 1920,
    height: 1080,
    aspectRatio: '16:9',
    orientation: 'landscape',
    fps: 30,
    size: 1000,
    category: 'unassigned',
    status: 'unused',
    usageCount: 0,
    isFavorite: false,
    tags: [],
    thumbnailUrl: '',
    objectUrl: '',
    hasAudio: overrides.type === 'video',
    createdAt: '2026-12-18T12:00:00.000Z',
    ...overrides
  };
}

test('sanitizeSmartMontagePlan filters unknown clipIds and clamps invalid timings', () => {
  const clips = [
    makeClip({ id: 'v1', type: 'video', duration: 8 }),
    makeClip({ id: 'img1', type: 'image', duration: 4 })
  ];

  const plan = sanitizeSmartMontagePlan(
    {
      summary: 'Testowy montaż',
      aspectRatio: '9:16',
      fitMode: 'invalid',
      letterbox: '2.39:1',
      colorPreset: 'teal_orange',
      subtitleStyle: 'karaoke',
      introCard: { enabled: true, text: 'Start filmu', duration: 99, animation: 'slide_up' },
      outroCard: { enabled: true, text: '   ', duration: 3 },
      clips: [
        { clipId: 'ghost', sourceStart: 0, sourceEnd: 5, speed: 1, transitionIn: 'fade' },
        { clipId: 'v1', sourceStart: -2, sourceEnd: 999, speed: 10, transitionIn: 'dissolve', transitionDuration: 5 },
        { clipId: 'img1', sourceStart: 2, sourceEnd: 2.1, speed: 3, transitionIn: 'light_leak', kenBurns: 'pan_left' }
      ]
    },
    clips,
    '16:9'
  );

  assert.equal(plan.aspectRatio, '9:16');
  assert.equal(plan.fitMode, 'fill');
  assert.equal(plan.colorPreset, 'teal_orange');
  assert.equal(plan.subtitleStyle, 'karaoke');
  assert.equal(plan.introCard.enabled, true);
  assert.equal(plan.introCard.duration, 15);
  assert.equal(plan.outroCard.enabled, false);
  assert.equal(plan.clips.length, 2);
  assert.equal(plan.clips[0].clipId, 'v1');
  assert.equal(plan.clips[0].sourceStart, 0);
  assert.equal(plan.clips[0].sourceEnd, 8);
  assert.equal(plan.clips[0].speed, 4);
  assert.equal(plan.clips[0].transitionIn, 'cut'); // first clip never fades from black
  assert.equal(plan.clips[1].clipId, 'img1');
  assert.equal(plan.clips[1].speed, 1); // images always 1x
  assert.equal(plan.clips[1].transitionIn, 'light_leak');
  assert.equal(plan.clips[1].kenBurns, 'pan_left');
});

test('sanitizeSmartMontagePlan falls back to original clip list if model returns none', () => {
  const clips = [
    makeClip({ id: 'a', type: 'video', duration: 5 }),
    makeClip({ id: 'b', type: 'image', duration: 3 })
  ];
  const plan = sanitizeSmartMontagePlan({ clips: [] }, clips, '16:9');
  assert.equal(plan.clips.length, 2);
  assert.equal(plan.clips[0].clipId, 'a');
  assert.equal(plan.clips[1].clipId, 'b');
  assert.equal(plan.clips[1].kenBurns, 'zoom_in');
});

test('applySmartMontagePlan builds resequenced timeline with cards and color preset', () => {
  const project = createEmptyProject();
  const c1 = makeClip({ id: 'c1', type: 'video', duration: 6 });
  const c2 = makeClip({ id: 'c2', type: 'image', duration: 4 });
  const seeded = { ...project, mediaLibrary: [c1, c2] };

  const plan = sanitizeSmartMontagePlan(
    {
      summary: 'Krótka rolka',
      aspectRatio: '9:16',
      fitMode: 'fill',
      letterbox: '1.85:1',
      colorPreset: 'cinematic_warm',
      subtitleStyle: 'minimal',
      introCard: { enabled: true, text: 'Dzień 1', subtitle: 'Podsumowanie', duration: 2.2, animation: 'fade_in' },
      outroCard: { enabled: true, text: 'Do zobaczenia', duration: 2.0, animation: 'fade_in' },
      clips: [
        { clipId: 'c2', sourceStart: 0, sourceEnd: 3, speed: 1, transitionIn: 'cut', kenBurns: 'zoom_out' },
        { clipId: 'c1', sourceStart: 1, sourceEnd: 5, speed: 1, transitionIn: 'dissolve', transitionDuration: 0.6 }
      ]
    },
    [c1, c2],
    '16:9'
  );

  const next = applySmartMontagePlan(seeded, plan, {
    applyOrderAndCuts: true,
    applyTransitions: true,
    applyCards: true,
    applyColorAndFormat: true
  });

  assert.equal(next.timelineItems.length, 2);
  assert.equal(next.timelineItems[0].clipId, 'c2');
  assert.equal(next.timelineItems[0].timelineStart, 0);
  assert.equal(next.timelineItems[0].duration, 3);
  assert.equal(next.timelineItems[0].titleCard?.text, 'Dzień 1');
  assert.equal(next.timelineItems[1].clipId, 'c1');
  assert.equal(next.timelineItems[1].timelineStart, 3);
  assert.equal(next.timelineItems[1].duration, 4);
  assert.equal(next.timelineItems[1].transitionIn, 'dissolve');
  assert.equal(next.timelineItems[1].outroCard?.text, 'Do zobaczenia');
  assert.equal(next.settings.aspectRatio, '9:16');
  assert.equal(next.settings.colorPreset, 'cinematic_warm');
  assert.equal(next.settings.letterbox, '1.85:1');
  assert.equal(getSmartMontagePlannedDuration(plan), 7);
});

test('sanitizeSmartMontagePlan enforces targetDurationSec, forced intro/outro cards, and overlayText layers', () => {
  const project = createEmptyProject();
  const c1 = makeClip({ id: 'v1', type: 'video', duration: 25 });
  const c2 = makeClip({ id: 'v2', type: 'video', duration: 25 });
  const seeded = { ...project, mediaLibrary: [c1, c2] };

  const plan = sanitizeSmartMontagePlan(
    {
      summary: 'Dynamiczny skrót',
      aspectRatio: '9:16',
      fitMode: 'fill',
      letterbox: 'none',
      colorPreset: 'vibrant_pop',
      subtitleStyle: 'cinematic',
      muteOriginalAudio: true,
      introCard: { enabled: false, text: '', duration: 2, animation: 'fade_in' },
      outroCard: { enabled: false, text: '', duration: 2, animation: 'fade_in' },
      clips: [
        { clipId: 'v1', sourceStart: 0, sourceEnd: 20, speed: 1, transitionIn: 'cut', overlayText: 'Scena 1' },
        { clipId: 'v2', sourceStart: 0, sourceEnd: 20, speed: 1, transitionIn: 'light_leak' }
      ]
    },
    [c1, c2],
    '9:16',
    {
      targetDurationSec: 12,
      forcedIntroText: 'Początek wyprawy',
      forcedOutroText: 'Koniec',
      includeCards: true
    }
  );

  assert.equal(plan.introCard.enabled, true);
  assert.equal(plan.introCard.text, 'Początek wyprawy');
  assert.equal(plan.outroCard.enabled, true);
  assert.equal(plan.outroCard.text, 'Koniec');
  const plannedDur = getSmartMontagePlannedDuration(plan);
  assert.ok(plannedDur >= 10 && plannedDur <= 14, `Expected ~12s, got ${plannedDur}`);

  const next = applySmartMontagePlan(seeded, plan, {
    applyOrderAndCuts: true,
    applyTransitions: true,
    applyCards: true,
    applyColorAndFormat: true
  });
  assert.equal(next.timelineItems[0].muted, true);
  assert.equal(next.textLayers.length, 1);
  assert.equal(next.textLayers[0].text, 'Scena 1');
});

test('applySmartMontagePlan applies rich per-clip & global commands while preserving spoken subtitles', () => {
  const project = createEmptyProject();
  const v1 = makeClip({ id: 'v1', type: 'video', duration: 15 });
  const img1 = makeClip({ id: 'img1', type: 'image', duration: 4 });
  const spokenSubtitle = {
    id: 'ai_sub_1',
    text: 'To są prawdziwe napisy z mowy',
    style: 'karaoke' as const,
    timelineStart: 0.4,
    duration: 2.1,
    positionY: 0.85,
    fontSize: 24,
    color: '#FFFFFF',
    backgroundColor: 'rgba(11, 13, 18, 0.72)'
  };
  const oldAiCard = {
    id: 'tl_ai_card_old',
    text: 'Stara karta',
    style: 'cinematic' as const,
    timelineStart: 0,
    duration: 2,
    positionY: 0.2,
    fontSize: 30,
    color: '#FFFFFF',
    backgroundColor: 'rgba(0,0,0,0.7)'
  };
  const seeded = {
    ...project,
    mediaLibrary: [v1, img1],
    textLayers: [spokenSubtitle, oldAiCard]
  };

  const plan = sanitizeSmartMontagePlan(
    {
      summary: 'Zoom, obrót, 60 FPS i napis u góry',
      aspectRatio: '16:9',
      fitMode: 'fit',
      letterbox: '2.39:1',
      colorPreset: 'cinematic_warm',
      colorAdjustments: { vignette: 45, saturation: 135 },
      subtitleStyle: 'cinematic',
      targetFps: 60,
      watermarkText: '@KapiStudio',
      audioDucking: true,
      introCard: { enabled: false, text: '', duration: 2, animation: 'fade_in' },
      outroCard: { enabled: false, text: '', duration: 2, animation: 'fade_in' },
      clips: [
        {
          clipId: 'v1',
          sourceStart: 0,
          sourceEnd: 9,
          speed: 3,
          volume: 1.4,
          scale: 2.6,
          rotation: 90,
          fitMode: 'blur',
          transitionIn: 'cut',
          transitionOut: 'dip_black',
          transitionDuration: 0.6,
          kenBurns: 'zoom_in',
          colorAdjustments: { contrast: 125 },
          overlayText: 'Rozdział 1',
          overlayPosition: 'top',
          overlayStyle: 'karaoke',
          overlayColor: '#00C2CB'
        },
        {
          clipId: 'img1',
          sourceStart: 0,
          sourceEnd: 35,
          speed: 1,
          transitionIn: 'dissolve',
          transitionDuration: 0.5,
          kenBurns: 'pan_right'
        }
      ]
    },
    [v1, img1],
    '16:9'
  );

  assert.equal(plan.targetFps, 60);
  assert.equal(plan.watermarkText, '@KapiStudio');
  assert.equal(plan.audioDucking, true);
  assert.equal(plan.clips[0].scale, 2.6);
  assert.equal(plan.clips[0].volume, 1.4);
  assert.equal(plan.clips[0].rotation, 90);
  assert.equal(plan.clips[1].sourceEnd, 35); // lifts 12s image cap

  const next = applySmartMontagePlan(seeded, plan, {
    applyOrderAndCuts: true,
    applyTransitions: true,
    applyCards: true,
    applyColorAndFormat: true
  });

  assert.equal(next.settings.targetFps, 60);
  assert.equal(next.settings.watermarkText, '@KapiStudio');
  assert.equal(next.settings.colorPreset, 'cinematic_warm');
  assert.equal(next.settings.colorGrade.vignette, 45);
  assert.equal(next.settings.colorGrade.saturation, 135);
  assert.equal(next.timelineItems[0].scale, 2.6);
  assert.equal(next.timelineItems[0].volume, 1.4);
  assert.equal(next.timelineItems[0].rotation, 90);
  assert.equal(next.timelineItems[0].fitMode, 'blur');
  assert.equal(next.timelineItems[0].transitionOut, 'dip_black');
  assert.equal(next.timelineItems[0].colorAdjustments?.contrast, 125);
  assert.equal(next.timelineItems[1].duration, 35);

  // Spoken subtitle preserved, old AI card replaced by new top overlay
  assert.equal(next.textLayers.length, 2);
  assert.ok(next.textLayers.some((l) => l.id === 'ai_sub_1'));
  const card = next.textLayers.find((l) => l.id.startsWith('tl_ai_card_'));
  assert.ok(card);
  assert.equal(card.text, 'Rozdział 1');
  assert.equal(card.positionY, 0.16);
  assert.equal(card.color, '#00C2CB');
});



test('local director ranks visually strong favourite clips and centers cuts around the best frame', () => {
  const opening = makeClip({ id: 'opening', type: 'video', duration: 20 });
  const favouriteHook = makeClip({ id: 'hook', type: 'video', duration: 20, isFavorite: true });
  const favouriteClimax = makeClip({ id: 'climax', type: 'video', duration: 20, isFavorite: true });

  const plan = generateLocalSmartMontagePlan(
    [opening, favouriteHook, favouriteClimax],
    undefined,
    {
      pacing: 'balanced',
      boostFavorites: true,
      trimSilence: true,
      includeCards: false,
      includeTransitions: false,
      visualAnalysis: {
        opening: { score: 0.2, bestTimeSec: 3, frameCount: 3 },
        hook: { score: 0.96, bestTimeSec: 14, frameCount: 4 },
        climax: { score: 0.74, bestTimeSec: 10, frameCount: 3 }
      }
    }
  );

  assert.equal(plan.clips[0].clipId, 'hook');
  assert.equal(plan.clips[plan.clips.length - 1].clipId, 'climax');
  assert.ok(plan.clips[0].sourceStart > 10);
  assert.ok(plan.clips[0].sourceStart < 14);
  assert.match(plan.summary, /analiza klatek/);
});

test('local director caps the number of shots in short edits instead of creating rapid flashes', () => {
  const clips = Array.from({ length: 24 }, (_, index) =>
    makeClip({ id: `clip-${index}`, type: 'video', duration: 20 })
  );

  const plan = generateLocalSmartMontagePlan(clips, undefined, {
    pacing: 'dynamic',
    boostFavorites: false,
    trimSilence: true,
    includeCards: false,
    includeTransitions: true,
    targetDurationSec: 8
  });

  assert.ok(plan.clips.length <= 9);
  assert.ok(plan.clips.every((item) => (item.sourceEnd - item.sourceStart) >= 0.8));
  assert.ok(getSmartMontagePlannedDuration(plan) <= 8.1);
});


test('local director applies explicit colour and pacing requests from natural language prompts', () => {
  const clip = makeClip({ id: 'cinema', type: 'video', duration: 24 });
  const plan = generateLocalSmartMontagePlan([clip], undefined, {
    prompt: 'Spokojniej, chłodniejszy obraz, więcej przestrzeni',
    includeCards: true,
    includeTransitions: false,
    boostFavorites: false
  });

  assert.equal(plan.colorPreset, 'nordic_frost');
  assert.match(plan.summary, /Spokojny/);
  assert.equal(plan.introCard.enabled, false);
});

test('sanitizeSmartMontagePlan preserves TikTok and Reels animated subtitle and overlay styles', () => {
  const clip = makeClip({ id: 'v1', type: 'video', duration: 10 });
  const plan = sanitizeSmartMontagePlan(
    {
      subtitleStyle: 'tiktok_bounce',
      clips: [
        {
          clipId: 'v1',
          sourceStart: 0,
          sourceEnd: 6,
          speed: 1,
          transitionIn: 'cut',
          overlayText: 'Hook!',
          overlayStyle: 'reel_glow'
        }
      ]
    },
    [clip],
    '9:16'
  );

  assert.equal(plan.subtitleStyle, 'tiktok_bounce');
  assert.equal(plan.clips[0].overlayStyle, 'reel_glow');
});
