// Audio worklet that tells the offscreen document when the tab is audible.
// It runs on the audio thread, so it sees every sample and is not slowed down
// when Chrome throttles the timers of a hidden document.

// -60 dBFS: a silent tab delivers exact zeros, so this only has to stay above
// the noise that lossy codecs leave in "silent" passages.
const AUDIBLE_PEAK = 0.001;
// After reporting sound, the meter rests for this long. The offscreen
// document keeps a larger margin around what it trims.
const REPORT_INTERVAL_SECONDS = 0.1;

function isAudible(channels) {
  return channels.some((samples) =>
    samples.some((sample) => Math.abs(sample) > AUDIBLE_PEAK),
  );
}

class SoundMeterProcessor extends AudioWorkletProcessor {
  #nextReport = 0;

  process([channels]) {
    // `currentTime` is the clock of the AudioContext, in seconds.
    if (currentTime >= this.#nextReport && isAudible(channels)) {
      this.#nextReport = currentTime + REPORT_INTERVAL_SECONDS;
      this.port.postMessage(currentTime);
    }
    return true;
  }
}

registerProcessor('sound-meter', SoundMeterProcessor);
