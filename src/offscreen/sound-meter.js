// Remembers when the captured audio was first and last audible, so that the
// silence before and after can be trimmed from the recording. The detection
// itself runs in an audio worklet (sound-meter-worklet.js).

const WORKLET_URL = new URL('./sound-meter-worklet.js', import.meta.url);
const PROCESSOR_NAME = 'sound-meter';

export class SoundMeter {
  #firstSound = null;
  #lastSound = null;

  /**
   * Starts listening to `source`.
   *
   * @param {AudioContext} audioContext
   * @param {AudioNode} source
   * @returns {Promise<SoundMeter>}
   */
  static async attach(audioContext, source) {
    await audioContext.audioWorklet.addModule(WORKLET_URL);
    const meter = new SoundMeter();
    const node = new AudioWorkletNode(audioContext, PROCESSOR_NAME, {
      numberOfOutputs: 0,
    });
    node.port.onmessage = ({ data: time }) => meter.#record(time);
    source.connect(node);
    return meter;
  }

  #record(time) {
    this.#firstSound ??= time;
    this.#lastSound = time;
  }

  /**
   * When sound was first and last heard, on the clock of the AudioContext
   * (seconds), or null if there has only been silence.
   */
  get soundInterval() {
    if (this.#firstSound === null) return null;
    return { first: this.#firstSound, last: this.#lastSound };
  }
}
