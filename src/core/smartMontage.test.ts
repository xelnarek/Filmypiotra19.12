import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applySmartMontagePlan,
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
  assert.equal(plan.introCard.duration, 6);
  assert.equal(plan.outroCard.enabled, false);
  assert.equal(plan.clips.length, 2);
  assert.equal(plan.clips[0].clipId, 'v1');
  assert.equal(plan.clips[0].sourceStart, 0);
  assert.equal(plan.clips[0].sourceEnd, 8);
  assert.equal(plan.clips[0].speed, 2);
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
