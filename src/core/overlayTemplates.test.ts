import test from 'node:test';
import assert from 'node:assert/strict';
import {
  LOWER_THIRD_PRESETS,
  STICKER_PRESETS,
  TITLE_CARD_TEMPLATES,
  computeCardAnimationState,
  computeOverlayVisualState,
  createCardOverlayFromTemplate
} from './overlayTemplates';

test('TITLE_CARD_TEMPLATES, LOWER_THIRD_PRESETS, and STICKER_PRESETS expose complete presets', () => {
  assert.equal(TITLE_CARD_TEMPLATES.length, 4);
  assert.equal(LOWER_THIRD_PRESETS.length, 3);
  assert.equal(STICKER_PRESETS.length, 6);
});

test('computeCardAnimationState handles typewriter progress, slide_up, pop_scale, zoom_fade, and exit fade', () => {
  const typewriterEarly = computeCardAnimationState(
    { text: 'Rozdział Pierwszy', animation: 'typewriter', duration: 2.5 },
    0.2
  );
  const typewriterMid = computeCardAnimationState(
    { text: 'Rozdział Pierwszy', animation: 'typewriter', duration: 2.5 },
    1.8
  );
  assert.ok(typewriterEarly.visibleCharsCount >= 1 && typewriterEarly.visibleCharsCount < 'Rozdział Pierwszy'.length);
  assert.equal(typewriterMid.visibleCharsCount, 'Rozdział Pierwszy'.length);
  assert.ok(typewriterMid.opacity > 0.9);

  const slideUpStart = computeCardAnimationState(
    { text: 'Intro', animation: 'slide_up', duration: 2 },
    0.05
  );
  assert.ok(slideUpStart.translateYPct > 0);

  const popStart = computeCardAnimationState(
    { text: 'Pop', animation: 'pop_scale', duration: 2 },
    0.05
  );
  assert.ok(popStart.scale < 1);

  const zoomStart = computeCardAnimationState(
    { text: 'Zoom', animation: 'zoom_fade', duration: 2 },
    0.05
  );
  assert.ok(zoomStart.scale > 1);

  const exitEnd = computeCardAnimationState(
    { text: 'Koniec', animation: 'zoom_fade', duration: 2 },
    1.99
  );
  assert.ok(exitEnd.opacity < 0.25);
});

test('computeOverlayVisualState computes entrance/exit motion and honors none mode', () => {
  const steady = computeOverlayVisualState(
    { opacity: 0.75, animation: 'none', duration: 3 },
    0.01
  );
  assert.deepEqual(steady, { opacity: 0.75, translateXPct: 0, translateYPct: 0, scale: 1 });

  const slideLeft = computeOverlayVisualState(
    { opacity: 1, animation: 'slide_left', duration: 3 },
    0.05
  );
  assert.ok(slideLeft.translateXPct < 0);
  assert.ok(slideLeft.opacity > 0 && slideLeft.opacity < 1);

  const popMid = computeOverlayVisualState(
    { opacity: 0.9, animation: 'pop', duration: 3 },
    1.5
  );
  assert.equal(popMid.scale, 1);
  assert.equal(popMid.opacity, 0.9);
});

test('createCardOverlayFromTemplate applies preset styles for intro and outro with optional overrides', () => {
  const tpl = TITLE_CARD_TEMPLATES[0];
  const intro = createCardOverlayFromTemplate(tpl, 'intro');
  assert.equal(intro.enabled, true);
  assert.equal(intro.templateStyle, tpl.templateStyle);
  assert.equal(intro.animation, tpl.animation);
  assert.equal(intro.text, tpl.defaultIntroText);
  assert.equal(intro.subtitle, tpl.defaultIntroSubtitle);

  const customOutro = createCardOverlayFromTemplate(tpl, 'outro', 'Koniec', 'Subskrybuj', 3.5);
  assert.equal(customOutro.text, 'Koniec');
  assert.equal(customOutro.subtitle, 'Subskrybuj');
  assert.equal(customOutro.duration, 3.5);
});
