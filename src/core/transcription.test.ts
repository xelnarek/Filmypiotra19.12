import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizeSegments } from './transcription';

test('sorts segments, cleans text, and joins near-contiguous speech', () => {
  const result = normalizeSegments(
    [
      { startSec: 1.04, endSec: 2, text: '  drugie   zdanie ' },
      { startSec: 0, endSec: 1, text: 'Pierwsze' }
    ],
    10
  );

  assert.deepEqual(result, [{ startSec: 0, endSec: 2, text: 'Pierwsze drugie zdanie' }]);
});

test('drops malformed segments and clamps valid timestamps to media duration', () => {
  const result = normalizeSegments(
    [
      { startSec: 9.9, endSec: 12, text: 'Koniec' },
      { startSec: Number.NaN, endSec: 2, text: 'Nieprawidłowe' },
      { startSec: 1, endSec: 2, text: '' },
      null
    ],
    10
  );

  assert.deepEqual(result, [{ startSec: 9.9, endSec: 10, text: 'Koniec' }]);
});

test('keeps separate captions separate and rejects invalid duration bounds', () => {
  const result = normalizeSegments(
    [
      { startSec: 0, endSec: 1, text: 'Pierwszy napis' },
      { startSec: 1.2, endSec: 2, text: 'Drugi napis' }
    ],
    3
  );

  assert.equal(result.length, 2);
  assert.deepEqual(normalizeSegments([{ startSec: 0, endSec: 1, text: 'Test' }], 0), []);
});
