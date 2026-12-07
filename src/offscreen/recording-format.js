// The audio formats a recording can be saved in, and the choice among them.
//
// Every format is an MP4 file, which is what the trimmer can cut.

/**
 * @typedef {object} RecordingFormat
 * @property {string} mimeType what MediaRecorder is asked to produce
 * @property {string} extension the extension of the saved file
 */

/** @type {readonly RecordingFormat[]} from the most to the least preferred */
const RECORDING_FORMATS = Object.freeze([
  // AAC-LC plays everywhere. Chrome can record it since version 126, but
  // only where the operating system provides the encoder: not on Linux, and
  // not in Chromium builds without proprietary codecs.
  { mimeType: 'audio/mp4;codecs=mp4a.40.2', extension: 'm4a' },
  // Opus is encoded by the browser itself, so it is always available, but
  // fewer players read it from an MP4 file.
  { mimeType: 'audio/mp4;codecs=opus', extension: 'mp4' },
]);

/**
 * Returns the preferred format among those the browser can record.
 *
 * @param {(mimeType: string) => boolean} isSupported
 * @returns {RecordingFormat}
 */
export function pickRecordingFormat(isSupported) {
  const format = RECORDING_FORMATS.find(({ mimeType }) => isSupported(mimeType));
  if (!format) throw new Error('This browser cannot record audio to an MP4 file.');
  return format;
}
