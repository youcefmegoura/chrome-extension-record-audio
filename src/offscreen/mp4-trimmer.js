// Cuts both ends off a recording without decoding or re-encoding it.
//
// Chrome's MediaRecorder writes a fragmented MP4: a header (ftyp + moov)
// followed by fragments, each a moof box (timing and sample sizes) and an
// mdat box (about one second of audio). Every fragment can be decoded on its
// own, so cutting is dropping whole fragments from either end, then shifting
// the start time (tfdt) of the ones that are kept so that the file starts at
// zero. The cut is therefore only as precise as a fragment is long.
//
// The recording is read in windows rather than at once: it can last 24 hours.

const HEADER_BYTES = 8;
const WINDOW_BYTES = 1 << 20;
// How far the timeline of the file may be from the duration measured while
// recording. Further than that, the cut points cannot be trusted.
const DURATION_TOLERANCE_SECONDS = 3;

/** Reads parts of a blob, fetching it one window at a time. */
class BlobReader {
  #blob;
  #window = null;
  #windowStart = 0;

  constructor(blob) {
    this.#blob = blob;
  }

  /** Resolves with a DataView over `length` bytes starting at `position`. */
  async view(position, length) {
    const inWindow =
      this.#window &&
      position >= this.#windowStart &&
      position + length <= this.#windowStart + this.#window.byteLength;
    if (!inWindow) {
      const end = position + Math.max(length, WINDOW_BYTES);
      this.#window = await this.#blob.slice(position, end).arrayBuffer();
      this.#windowStart = position;
    }
    return new DataView(this.#window, position - this.#windowStart, length);
  }
}

function readBoxHeader(view, offset, end) {
  const size = view.getUint32(offset);
  // Also rejects the 64-bit and "until the end of the file" sizes (1 and 0),
  // which Chrome does not write.
  if (size < HEADER_BYTES || offset + size > end) {
    throw new Error('Unexpected MP4 layout.');
  }
  const type = String.fromCharCode(
    ...[4, 5, 6, 7].map((index) => view.getUint8(offset + index)),
  );
  return { type, offset, size };
}

/** Finds a box by its path, e.g. ['moov', 'trak'], within [start, end). */
function findBox(view, [type, ...children], start = 0, end = view.byteLength) {
  for (let offset = start; offset + HEADER_BYTES <= end; ) {
    const box = readBoxHeader(view, offset, end);
    if (box.type === type) {
      if (children.length === 0) return box;
      return findBox(view, children, box.offset + HEADER_BYTES, box.offset + box.size);
    }
    offset += box.size;
  }
  throw new Error(`MP4 box "${type}" not found.`);
}

/** The number of time units per second used by the fragments' start times. */
function readTimescale(moov) {
  const mdhd = findBox(moov, ['moov', 'trak', 'mdia', 'mdhd']);
  const content = mdhd.offset + HEADER_BYTES;
  // Version 1 stores the two dates before the timescale on 64 bits each.
  return moov.getUint32(content + (moov.getUint8(content) === 1 ? 20 : 12));
}

function readFragment(moof, position) {
  const tfdt = findBox(moof, ['moof', 'traf', 'tfdt']);
  const content = tfdt.offset + HEADER_BYTES;
  const wide = moof.getUint8(content) === 1;
  const startTimeOffset = content + 4;
  return {
    position,
    wide,
    startTimePosition: position + startTimeOffset,
    startTime: wide
      ? Number(moof.getBigUint64(startTimeOffset))
      : moof.getUint32(startTimeOffset),
  };
}

async function readLayout(recording) {
  const reader = new BlobReader(recording);
  const fragments = [];
  let timescale = null;
  for (let position = 0; position < recording.size; ) {
    const header = await reader.view(position, HEADER_BYTES);
    const { type, size } = readBoxHeader(header, 0, recording.size - position);
    if (type === 'moov') {
      timescale = readTimescale(await reader.view(position, size));
    } else if (type === 'moof') {
      fragments.push(readFragment(await reader.view(position, size), position));
    }
    position += size;
  }
  if (!timescale || fragments.length === 0) throw new Error('Unexpected MP4 layout.');
  return { timescale, fragments };
}

function encodeStartTime(startTime, wide) {
  const bytes = new DataView(new ArrayBuffer(wide ? 8 : 4));
  if (wide) bytes.setBigUint64(0, BigInt(startTime));
  else bytes.setUint32(0, startTime);
  return bytes.buffer;
}

/**
 * Resolves with `recording` reduced to the fragments that overlap the
 * interval to keep. Rejects if the file is not laid out as expected or does
 * not match `duration`; the caller then still has the untouched recording.
 *
 * @param {Blob} recording a fragmented MP4 written by MediaRecorder
 * @param {object} interval in seconds from the start of the recording
 * @param {number} interval.from where the part to keep starts
 * @param {number} interval.until where the part to keep ends
 * @param {number} interval.duration how long the recording lasted
 * @returns {Promise<Blob>}
 */
export async function trimRecording(recording, { from, until, duration }) {
  const { timescale, fragments } = await readLayout(recording);
  // A fragment lasts until the next one starts; the last one, until the end.
  const endTime = (index) => fragments[index + 1]?.startTime ?? Infinity;

  if (Math.abs(fragments.at(-1).startTime / timescale - duration) > DURATION_TOLERANCE_SECONDS) {
    throw new Error('The recording does not match the duration that was measured.');
  }
  const first = fragments.findIndex((_, index) => endTime(index) > from * timescale);
  const last = fragments.findLastIndex(({ startTime }) => startTime < until * timescale);
  if (first === -1 || last < first) throw new Error('Nothing is left after trimming.');
  if (first === 0 && last === fragments.length - 1) return recording;

  const shift = fragments[first].startTime;
  const end = fragments[last + 1]?.position ?? recording.size;
  const parts = [recording.slice(0, fragments[0].position)];
  let cursor = fragments[first].position;
  if (shift > 0) {
    for (const fragment of fragments.slice(first, last + 1)) {
      parts.push(
        recording.slice(cursor, fragment.startTimePosition),
        encodeStartTime(fragment.startTime - shift, fragment.wide),
      );
      cursor = fragment.startTimePosition + (fragment.wide ? 8 : 4);
    }
  }
  parts.push(recording.slice(cursor, end));
  return new Blob(parts, { type: recording.type });
}
