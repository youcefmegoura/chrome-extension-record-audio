# Tab Audio Recorder

A Chrome extension that records the audio of the current tab to a `.m4a`
file. You can mute or unmute what you hear at any time: the recording always
gets the full audio.

[![Add to Chrome](https://img.shields.io/chrome-web-store/v/jplddchkckofkpkdkjfiofekhnekcokd?label=Add%20to%20Chrome&logo=googlechrome&logoColor=white&color=0b57d0&style=for-the-badge)](https://chromewebstore.google.com/detail/tab-audio-recorder/jplddchkckofkpkdkjfiofekhnekcokd)

## Features

- Records the current tab's audio (AAC in MP4, 64 kbit/s). Where the browser
  cannot encode AAC, it records Opus in MP4 instead (see [Usage](#usage)).
- Listening is independent from recording: mute the tab for yourself while it
  keeps being recorded.
- Keyboard shortcut to mute or unmute: `Alt+Shift+M` (editable in
  `chrome://extensions/shortcuts`).
- Toolbar badge while recording: green when you can hear the tab, red when it
  is muted.
- Automatic stop: end and save the recording after a duration you choose
  (hours, minutes and seconds), with a live countdown. Optionally closes the
  recorded tab once the file is saved.
- Trims the silence at the start and at the end of the recording, without
  re-encoding it. On by default; a switch in the popup turns it off.
- Saves the file automatically if the recorded tab is closed.
- If a recording cannot be saved, the toolbar badge shows `!` and the popup
  says why the next time you open it.
- No build step, no dependencies, no data leaves your computer.

## Install

Open the extension on the [Chrome Web Store](https://chromewebstore.google.com/detail/tab-audio-recorder/jplddchkckofkpkdkjfiofekhnekcokd)
and click **Add to Chrome**. It needs Chrome 126 or later, and Chrome keeps it
up to date by itself.

Pin the extension to the toolbar (puzzle icon > pin) to see its badge.

### Manual install

Every version is also on the
[releases page](https://github.com/youcefmegoura/chrome-extension-record-audio/releases),
for when you want an earlier one, or the latest one while the store is still
reviewing it. A version installed this way is not updated automatically.

1. [Download the latest version](https://github.com/youcefmegoura/chrome-extension-record-audio/releases/latest/download/tab-audio-recorder.zip)
   and unzip it. Keep the `tab-audio-recorder` folder somewhere permanent:
   Chrome loads the extension from it every time it starts.
2. Open `chrome://extensions`.
3. Turn on **Developer mode** (top right).
4. Click **Load unpacked** and select the `tab-audio-recorder` folder.

To update, download the latest version again, replace the contents of the
folder, and click the reload button of the extension in `chrome://extensions`.

## Usage

1. Open the tab you want to record and click the extension icon.
2. Click **Start recording this tab**.
3. Use **Unmute (hear it)** / **Mute (keep recording)**, or the keyboard
   shortcut, to choose whether you hear the tab. A new recording starts muted
   unless you unmuted last time.
4. Click **Stop and save file**. The recording is downloaded as
   `tab-audio-<date>T<time>.m4a` (local time) in your downloads folder.

Chrome relies on the operating system to encode AAC. Where there is no
encoder, as on Linux and in Chromium builds without proprietary codecs, the
recording is saved as Opus in a `.mp4` file instead. Chrome, Firefox, VLC and
ffmpeg play it; some other players do not.

While a recording is running, the popup shows a **Stop automatically** card.
Set a duration in hours, minutes and seconds (30 seconds to 23 h 59 min 59 s)
and click **Schedule**: the recording stops and is saved after that duration,
counted from the click. The fields then lock and count down, and the button
becomes **Cancel**, which removes the timer and keeps recording. The popup can
stay closed: the recording is stopped and saved in the background.

With **Close the tab once saved** on, in the same card, the recorded tab is
closed after an automatic stop, as soon as the file has been downloaded. The
tab stays open when you stop the recording yourself, and when the recording
could not be saved. Off by default.

With **Trim silence at start and end** on, the saved file starts shortly
before the first sound and ends shortly after the last one; silences in
between are kept. The cut is made on one-second boundaries, so up to a second
or so of silence can remain on each side. If the whole recording is silent, no
file is saved and the popup says so. The switch can be changed at any time,
including while recording: the position it is in when the recording ends is
the one that counts.

Chrome cannot capture its own pages (`chrome://...`, the Web Store); starting a
recording there shows an error.

## How it works

A Manifest V3 service worker cannot use `MediaRecorder`, so the recording runs
in an [offscreen document](https://developer.chrome.com/docs/extensions/reference/api/offscreen):

1. The popup asks the service worker to start.
2. The service worker gets a stream id for the tab with
   [`chrome.tabCapture`](https://developer.chrome.com/docs/extensions/reference/api/tabCapture)
   and creates the offscreen document.
3. The offscreen document opens the stream and records it. Chrome mutes a
   captured tab locally, so the stream is also played back through a gain node:
   gain 1 when you want to hear it, gain 0 when muted. The recorder reads the
   stream directly, so the gain never affects the file.
4. When the recording ends, the service worker downloads it and closes the
   offscreen document once the download has finished.
5. If asked to, it then closes the recorded tab with
   [`chrome.tabs.remove`](https://developer.chrome.com/docs/extensions/reference/api/tabs#method-remove),
   which needs no permission. This comes last because closing a captured tab
   ends its capture.

Trimming does not decode the audio, which would not fit in memory for a long
recording. While recording, an
[audio worklet](https://developer.mozilla.org/en-US/docs/Web/API/AudioWorklet)
notes when the tab was first and last audible. The recorder writes a
fragmented MP4, about one second of audio per fragment, each decodable on its
own: trimming drops the fragments outside the audible part and shifts the
start times of the others. If the file is not laid out as expected, it is
saved whole.

The service worker keeps no state in memory, because Chrome suspends it when
idle. The existence of the offscreen document tells whether a recording is in
progress; the rest is in `chrome.storage`. For the same reason, the automatic
stop is a
[`chrome.alarms`](https://developer.chrome.com/docs/extensions/reference/api/alarms)
alarm rather than a timer in the worker.

A second alarm watches every save: if the recording is not handed over or its
download never settles, the session is ended and the failure is reported,
instead of leaving the extension stuck in the saving state.

## Permissions

| Permission   | Why it is needed                                              |
| ------------ | ------------------------------------------------------------- |
| `tabCapture` | Capture the audio of the tab.                                 |
| `activeTab`  | Allow capturing the tab on which you opened the popup.        |
| `offscreen`  | Create the hidden document that runs the recorder.            |
| `downloads`  | Save the recording to your downloads folder.                  |
| `storage`    | Remember your preferences and the state of a pending save.    |
| `alarms`     | Stop the recording at the scheduled time.                     |

## Privacy

The extension collects nothing and makes no network request: see the
[privacy policy](PRIVACY.md).

## Contributing

Bug reports and pull requests are welcome: see [CONTRIBUTING.md](CONTRIBUTING.md),
which also explains how releases reach the Chrome Web Store.

## License

Licensed under the [Apache License 2.0](LICENSE). See [NOTICE](NOTICE).
