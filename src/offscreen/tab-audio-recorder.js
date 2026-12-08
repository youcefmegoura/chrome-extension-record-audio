// Captures a tab's audio stream and records it.
//
// Chrome mutes a tab locally while it is captured. To let the user listen,
// the captured stream is played back through a gain node: gain 1 = audible,
// gain 0 = silent. The recorder reads the stream directly, so the recording
// is identical whichever way the gain is set.
//
// A sound meter listens to the same stream. When the recording ends, it tells
// where the audible part starts and ends, so that the silence around it can
// be trimmed from the file.

import { trimRecording } from './mp4-trimmer.js';
import { pickRecordingFormat } from './recording-format.js';
import { SoundMeter } from './sound-meter.js';

// Every recording format is an MP4 file, whichever codec it holds.
const CONTAINER_TYPE = 'audio/mp4';
// Favors small files; fine for speech, audibly lossy for music.
const AUDIO_BITS_PER_SECOND = 64_000;
const CHUNK_INTERVAL_MS = 1000;
// Silence kept on each side of the audible part when trimming. It also covers
// what the sound meter and the two clocks involved cannot resolve.
const TRIM_MARGIN_SECONDS = 0.5;
// How long trimming may take before the recording is saved whole instead.
// It bounds the time a recording takes to be ready once it has ended.
const TRIM_TIME_LIMIT_MS = 60_000;

export class TabAudioRecorder {
  #onComplete;
  #onError;
  #stream = null;
  #audioContext = null;
  #monitorGain = null;
  #soundMeter = null;
  #recorder = null;
  // The format of the recording in progress, chosen when it starts.
  #format = null;
  // When the recorder started, on the clock of the audio context (seconds).
  #startedAt = null;
  #trim = true;
  #chunks = [];
  #finishing = false;

  /**
   * Both callbacks may return a promise; the recorder is `finishing` until
   * it settles.
   *
   * @param {object} callbacks
   * @param {(recording: Blob, extension: string) => unknown} callbacks.onComplete
   *   called with the recording and the extension of the file to save it as
   *   when the recording ends, whether stop() was called or the tab was closed.
   * @param {(error: Error) => unknown} callbacks.onError called when the
   *   recording ends with nothing to save.
   */
  constructor({ onComplete, onError }) {
    this.#onComplete = onComplete;
    this.#onError = onError;
  }

  /**
   * @param {string} streamId
   * @param {object} options
   * @param {boolean} options.hear whether the user hears the tab
   * @param {boolean} options.trim whether to trim the silence at both ends
   */
  async start(streamId, { hear, trim }) {
    if (this.#recorder) throw new Error('A recording is already in progress.');
    try {
      this.#format = pickRecordingFormat((mimeType) =>
        MediaRecorder.isTypeSupported(mimeType),
      );
      this.#stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          mandatory: { chromeMediaSource: 'tab', chromeMediaSourceId: streamId },
        },
        video: false,
      });
      this.#trim = trim;
      await this.#startAudioGraph(hear);
      this.#startRecorder();
    } catch (err) {
      this.#release();
      throw err;
    }
  }

  setMonitor(hear) {
    if (this.#monitorGain) this.#monitorGain.gain.value = hear ? 1 : 0;
  }

  /** Can change until the recording ends: the last value applies. */
  setTrim(trim) {
    this.#trim = trim;
  }

  stop() {
    if (this.#recorder && this.#recorder.state !== 'inactive') this.#recorder.stop();
  }

  /**
   * Whether a recording has ended and is still being prepared or handed over
   * to its callback. This lasts a bounded time.
   */
  get finishing() {
    return this.#finishing;
  }

  async #startAudioGraph(hear) {
    this.#audioContext = new AudioContext();
    const source = this.#audioContext.createMediaStreamSource(this.#stream);
    this.#monitorGain = this.#audioContext.createGain();
    this.setMonitor(hear);
    source.connect(this.#monitorGain);
    this.#monitorGain.connect(this.#audioContext.destination);
    try {
      this.#soundMeter = await SoundMeter.attach(this.#audioContext, source);
    } catch (err) {
      // Trimming is a convenience: record without it rather than not at all.
      console.error('No sound meter; the recording will not be trimmed:', err);
    }
    await this.#audioContext.resume();
  }

  #startRecorder() {
    this.#chunks = [];
    this.#recorder = new MediaRecorder(this.#stream, {
      mimeType: this.#format.mimeType,
      audioBitsPerSecond: AUDIO_BITS_PER_SECOND,
    });
    this.#recorder.ondataavailable = ({ data }) => {
      if (data.size > 0) this.#chunks.push(data);
    };
    this.#recorder.onstart = () => {
      this.#startedAt = this.#audioContext.currentTime;
    };
    this.#recorder.onerror = ({ error }) => console.error('Recorder error:', error);
    // Fires on stop(), on a recorder error, and when the tab is closed.
    this.#recorder.onstop = () => this.#finish();
    this.#recorder.start(CHUNK_INTERVAL_MS);
  }

  async #finish() {
    this.#finishing = true;
    try {
      const recording = new Blob(this.#chunks, { type: CONTAINER_TYPE });
      const { extension } = this.#format;
      const trim = this.#trim;
      const timeline = this.#readTimeline();
      this.#release();

      if (recording.size === 0) {
        await this.#onError(new Error('No audio was captured.'));
      } else if (!trim || !timeline) {
        await this.#onComplete(recording, extension);
      } else if (!timeline.audible) {
        await this.#onError(new Error('Only silence was recorded, so no file was saved.'));
      } else {
        await this.#onComplete(await trimmed(recording, timeline), extension);
      }
    } finally {
      this.#finishing = false;
    }
  }

  /**
   * Describes the recording in seconds from its start: its duration and the
   * part to keep when trimming (null if there was only silence). Returns null
   * if this is unknown, because the sound meter or the recorder did not start.
   */
  #readTimeline() {
    if (!this.#soundMeter || this.#startedAt === null) return null;
    const sound = this.#soundMeter.soundInterval;
    return {
      duration: this.#audioContext.currentTime - this.#startedAt,
      audible: sound && {
        from: sound.first - this.#startedAt - TRIM_MARGIN_SECONDS,
        until: sound.last - this.#startedAt + TRIM_MARGIN_SECONDS,
      },
    };
  }

  #release() {
    this.#stream?.getTracks().forEach((track) => track.stop());
    this.#audioContext?.close();
    this.#stream = null;
    this.#audioContext = null;
    this.#monitorGain = null;
    this.#soundMeter = null;
    this.#recorder = null;
    this.#format = null;
    this.#startedAt = null;
    this.#chunks = [];
  }
}

/**
 * Trims `recording`, or returns it whole if it cannot be trimmed or if
 * trimming takes too long.
 */
async function trimmed(recording, { duration, audible }) {
  let timer;
  const timeLimit = new Promise((_, reject) => {
    timer = setTimeout(
      () => reject(new Error('Trimming took too long.')),
      TRIM_TIME_LIMIT_MS,
    );
  });
  try {
    return await Promise.race([
      trimRecording(recording, { ...audible, duration }),
      timeLimit,
    ]);
  } catch (err) {
    console.error('The recording could not be trimmed and is saved whole:', err);
    return recording;
  } finally {
    clearTimeout(timer);
  }
}
