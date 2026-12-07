import assert from 'node:assert/strict';
import { test } from 'node:test';

import { pickRecordingFormat } from '../src/offscreen/recording-format.js';

const AAC = 'audio/mp4;codecs=mp4a.40.2';
const OPUS = 'audio/mp4;codecs=opus';

const supporting = (...mimeTypes) => (mimeType) => mimeTypes.includes(mimeType);

test('prefers AAC, saved as .m4a', () => {
  const format = pickRecordingFormat(supporting(AAC, OPUS));

  assert.deepEqual(format, { mimeType: AAC, extension: 'm4a' });
});

test('falls back to Opus, saved as .mp4, when AAC cannot be encoded', () => {
  const format = pickRecordingFormat(supporting(OPUS));

  assert.deepEqual(format, { mimeType: OPUS, extension: 'mp4' });
});

test('fails when the browser can record none of the formats', () => {
  assert.throws(() => pickRecordingFormat(supporting()), /cannot record audio/);
});
