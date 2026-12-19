import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeNextRenderTime,
  detectPreferredExportFormat,
  getRenderFrameIntervalMs,
  isWebCodecsEnvironmentAvailable,
  pickH264CodecCandidates
} from './videoExporter';

test('pickH264CodecCandidates picks resolution- and framerate-appropriate AVC levels', () => {
  const hd720 = pickH264CodecCandidates(1280, 720, 30);
  assert.ok(hd720[0].startsWith('avc1.4D001F'));

  const fhd1080p60 = pickH264CodecCandidates(1920, 1080, 60);
  assert.ok(fhd1080p60.includes('avc1.64002A'));

  const uhd4k = pickH264CodecCandidates(3840, 2160, 60);
  assert.ok(uhd4k.includes('avc1.640033'));
});

test('isWebCodecsEnvironmentAvailable returns boolean safely in Node/browser environments', () => {
  const available = isWebCodecsEnvironmentAvailable();
  assert.equal(typeof available, 'boolean');
  const pref = detectPreferredExportFormat(true);
  assert.ok(pref.ext === 'mp4' || pref.ext === 'webm');
  assert.ok(getRenderFrameIntervalMs(60) < getRenderFrameIntervalMs(30));
});

test('computeNextRenderTime locks to WebAudio elapsed clock when mixed audio is active and clamps visual steps', () => {
  const locked = computeNextRenderTime({
    hasMixedAudio: true,
    audioElapsedSec: 4.2,
    currentSimTime: 4.0,
    rawStepSec: 0.016,
    frameIntervalMs: 33.3,
    totalDuration: 10
  });
  assert.equal(locked, 4.2);

  const clampedVisual = computeNextRenderTime({
    hasMixedAudio: false,
    audioElapsedSec: 0,
    currentSimTime: 1.0,
    rawStepSec: 2.5,
    frameIntervalMs: 33.3,
    totalDuration: 10
  });
  assert.equal(clampedVisual, 1.25);
});
