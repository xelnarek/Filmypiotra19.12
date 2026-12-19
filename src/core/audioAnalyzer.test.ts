import test from 'node:test';
import assert from 'node:assert/strict';
import { createMonoAnalysisSamples, type AudioAnalysisBufferSource } from './audioAnalyzer';

function fakeBuffer(
  channels: Float32Array[],
  sampleRate: number
): AudioAnalysisBufferSource {
  const length = channels[0]?.length || 0;
  return {
    sampleRate,
    length,
    numberOfChannels: channels.length,
    duration: sampleRate > 0 ? length / sampleRate : 0,
    getChannelData(channel: number) {
      return channels[channel];
    }
  };
}

test('audio analysis downmixes stereo and downsamples without allocating a full-length mono copy', () => {
  const source = fakeBuffer(
    [
      new Float32Array([1, 3, 5, 7]),
      new Float32Array([3, 5, 7, 9])
    ],
    16_000
  );

  const result = createMonoAnalysisSamples(source, { targetSampleRate: 8_000 });

  assert.equal(result.sampleRate, 8_000);
  assert.equal(result.sourceOffsetSec, 0);
  assert.deepEqual(Array.from(result.samples), [3, 7]);
});

test('audio analysis extracts only the requested source interval', () => {
  const mono = Float32Array.from({ length: 10_000 }, (_, index) => index / 10_000);
  const source = fakeBuffer([mono], 1_000);

  const result = createMonoAnalysisSamples(source, {
    startSec: 2,
    endSec: 3,
    targetSampleRate: 8_000
  });

  assert.equal(result.sourceOffsetSec, 2);
  assert.equal(result.sampleRate, 1_000);
  assert.equal(result.samples.length, 1_000);
  assert.equal(result.samples[0], mono[2_000]);
  assert.equal(result.samples[result.samples.length - 1], mono[2_999]);
});

test('audio analysis caps its working sample rate and returns an empty buffer for empty ranges', () => {
  const source = fakeBuffer([new Float32Array(48_000)], 48_000);
  const reduced = createMonoAnalysisSamples(source, { targetSampleRate: 24_000 });
  assert.ok(reduced.sampleRate <= 24_000);
  assert.ok(reduced.samples.length < source.length);

  const empty = createMonoAnalysisSamples(source, { startSec: 2, endSec: 1 });
  assert.equal(empty.samples.length, 0);
});
