import test from 'node:test';
import assert from 'node:assert/strict';
import {
  filterDuplicateImportFiles,
  getMediaClipImportIdentity,
  getMediaImportIdentity
} from './mediaImport';

test('media import identity normalizes Unicode names and case', () => {
  const composed = getMediaImportIdentity({
    name: 'Zażółć.jpg',
    size: 1024,
    lastModified: 1_700_000_000_123,
    mimeType: 'image/jpeg'
  });
  const decomposed = getMediaImportIdentity({
    name: 'Zażółć.JPG',
    size: 1024,
    lastModified: 1_700_000_000_123,
    mimeType: 'IMAGE/JPEG'
  });
  assert.equal(composed, decomposed);
});

test('same file metadata is deduplicated but a changed timestamp, size, type or name is retained', () => {
  const base = {
    name: 'clip.mp4',
    size: 25_000_000,
    lastModified: 1_700_000_000_123,
    mimeType: 'video/mp4'
  };
  const existing = new Set([getMediaImportIdentity(base)]);
  const result = filterDuplicateImportFiles(
    [
      { ...base },
      { ...base, lastModified: base.lastModified + 1000 },
      { ...base, size: base.size + 1 },
      { ...base, mimeType: 'video/quicktime' },
      { ...base, name: 'other.mp4' }
    ],
    existing
  );

  assert.equal(result.duplicateFiles.length, 1);
  assert.equal(result.uniqueFiles.length, 4);
  assert.equal(result.duplicateFiles[0].name, 'clip.mp4');
});

test('duplicate files are also detected within the same multi-file selection', () => {
  const file = {
    name: 'same.wav',
    size: 10_000,
    lastModified: 123_456,
    mimeType: 'audio/wav'
  };
  const result = filterDuplicateImportFiles([file, { ...file }, { ...file, name: 'different.wav' }], []);

  assert.equal(result.uniqueFiles.length, 2);
  assert.equal(result.duplicateFiles.length, 1);
});

test('legacy media clips without a persisted file timestamp do not cause false-positive matches', () => {
  assert.equal(getMediaClipImportIdentity({
    name: 'legacy.mp4',
    size: 100,
    mimeType: 'video/mp4'
  }), '');
});
