import assert from 'node:assert/strict';
import { test } from 'node:test';

import { trimRecording } from '../src/offscreen/mp4-trimmer.js';

const TIMESCALE = 48_000;

function box(type, ...contents) {
  const body = Buffer.concat(contents);
  const header = Buffer.alloc(8);
  header.writeUInt32BE(body.length + 8);
  header.write(type, 4, 'latin1');
  return Buffer.concat([header, body]);
}

function uint32(...values) {
  const buffer = Buffer.alloc(values.length * 4);
  values.forEach((value, index) => buffer.writeUInt32BE(value, index * 4));
  return buffer;
}

function uint64(value) {
  const buffer = Buffer.alloc(8);
  buffer.writeBigUInt64BE(BigInt(value));
  return buffer;
}

const VERSION_0 = uint32(0);
const VERSION_1 = uint32(0x01000000);

/** ftyp + moov, with the boxes the trimmer does not read left empty. */
function header() {
  // Version 1 mdhd: creation and modification dates on 64 bits, timescale.
  const mdhd = box('mdhd', VERSION_1, uint64(0), uint64(0), uint32(TIMESCALE), uint64(0));
  return Buffer.concat([
    box('ftyp', Buffer.from('isom')),
    box('moov', box('mvhd'), box('trak', box('tkhd'), box('mdia', mdhd, box('hdlr')))),
  ]);
}

/** A moof + mdat pair that starts at `seconds` and holds `payload`. */
function fragment(seconds, payload, { wide = true } = {}) {
  const startTime = seconds * TIMESCALE;
  const tfdt = wide
    ? box('tfdt', VERSION_1, uint64(startTime))
    : box('tfdt', VERSION_0, uint32(startTime));
  return Buffer.concat([
    box('moof', box('mfhd', uint32(0, 1)), box('traf', box('tfhd', uint32(0, 1)), tfdt)),
    box('mdat', Buffer.from(payload)),
  ]);
}

/** A recording of one-second fragments holding 'a', 'b', 'c'... */
function recording(seconds, options) {
  const fragments = Array.from({ length: seconds }, (_, index) =>
    fragment(index, String.fromCharCode(97 + index), options),
  );
  return new Blob([header(), ...fragments], { type: 'audio/mp4' });
}

/** Lists the fragments of a file as [start time in seconds, payload]. */
async function describe(blob) {
  const file = Buffer.from(await blob.arrayBuffer());
  const fragments = [];
  let startTime = null;
  const walk = (start, end) => {
    for (let offset = start; offset < end; ) {
      const size = file.readUInt32BE(offset);
      const type = file.toString('latin1', offset + 4, offset + 8);
      const content = offset + 8;
      if (type === 'moof' || type === 'traf') walk(content, offset + size);
      if (type === 'tfdt') {
        startTime =
          file[content] === 1
            ? Number(file.readBigUInt64BE(content + 4))
            : file.readUInt32BE(content + 4);
      }
      if (type === 'mdat') {
        fragments.push([startTime / TIMESCALE, file.toString('latin1', content, offset + size)]);
      }
      offset += size;
    }
  };
  walk(0, file.length);
  return fragments;
}

test('drops the fragments outside the interval and restarts the timeline at zero', async () => {
  const trimmed = await trimRecording(recording(6), { from: 2.4, until: 3.6, duration: 6 });

  assert.deepEqual(await describe(trimmed), [[0, 'c'], [1, 'd']]);
  assert.equal(trimmed.type, 'audio/mp4');
});

test('keeps the header of the file untouched', async () => {
  const trimmed = await trimRecording(recording(6), { from: 2.4, until: 3.6, duration: 6 });

  const expected = header();
  const actual = Buffer.from(await trimmed.arrayBuffer()).subarray(0, expected.length);
  assert.deepEqual(actual, expected);
});

test('trims the end only, without rewriting the fragments it keeps', async () => {
  const original = recording(4);

  const trimmed = await trimRecording(original, { from: -0.5, until: 1.5, duration: 4 });

  assert.deepEqual(await describe(trimmed), [[0, 'a'], [1, 'b']]);
  const expected = Buffer.from(await original.arrayBuffer()).subarray(0, trimmed.size);
  assert.deepEqual(Buffer.from(await trimmed.arrayBuffer()), expected);
});

test('trims the start only', async () => {
  const trimmed = await trimRecording(recording(4), { from: 2.5, until: 9, duration: 4 });

  assert.deepEqual(await describe(trimmed), [[0, 'c'], [1, 'd']]);
});

test('keeps a fragment that the interval only touches', async () => {
  const trimmed = await trimRecording(recording(4), { from: 1.99, until: 2.01, duration: 4 });

  assert.deepEqual(await describe(trimmed), [[0, 'b'], [1, 'c']]);
});

test('returns the recording itself when there is nothing to trim', async () => {
  const original = recording(3);

  const trimmed = await trimRecording(original, { from: 0.2, until: 2.8, duration: 3 });

  assert.equal(trimmed, original);
});

test('rewrites 32-bit start times too', async () => {
  const original = recording(4, { wide: false });

  const trimmed = await trimRecording(original, { from: 1.5, until: 2.5, duration: 4 });

  assert.deepEqual(await describe(trimmed), [[0, 'b'], [1, 'c']]);
});

test('handles a recording larger than one read window', async () => {
  const payload = 'x'.repeat(700_000);
  const original = new Blob([header(), ...[0, 1, 2, 3].map((s) => fragment(s, payload))]);

  const trimmed = await trimRecording(original, { from: 1.5, until: 2.5, duration: 4 });

  assert.deepEqual(await describe(trimmed), [[0, payload], [1, payload]]);
});

test('refuses a recording whose timeline does not match the measured duration', async () => {
  await assert.rejects(
    trimRecording(recording(4), { from: 1.5, until: 2.5, duration: 60 }),
    /does not match/,
  );
});

test('refuses an interval that lies outside the recording', async () => {
  await assert.rejects(
    trimRecording(recording(4), { from: -3, until: -1, duration: 4 }),
    /Nothing is left/,
  );
});

test('refuses a file that is not a fragmented MP4', async () => {
  const notMp4 = new Blob([Buffer.from('this is not an MP4 file at all')]);
  const noFragments = new Blob([header()]);
  const truncated = recording(4).slice(0, -1);
  const interval = { from: 1.5, until: 2.5, duration: 4 };

  await assert.rejects(trimRecording(notMp4, interval), /Unexpected MP4 layout/);
  await assert.rejects(trimRecording(noFragments, interval), /Unexpected MP4 layout/);
  await assert.rejects(trimRecording(truncated, interval), /Unexpected MP4 layout/);
});
