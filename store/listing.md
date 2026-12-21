# Chrome Web Store listing

Everything the [Developer Dashboard](https://chrome.google.com/webstore/devconsole)
asks for, ready to paste. Keep this file in step with the dashboard: the store
rejects or removes an item whose listing or privacy answers do not match what
the extension does.

Sources:
[listing](https://developer.chrome.com/docs/webstore/cws-dashboard-listing),
[privacy](https://developer.chrome.com/docs/webstore/cws-dashboard-privacy),
[distribution](https://developer.chrome.com/docs/webstore/cws-dashboard-distribution),
[images](https://developer.chrome.com/docs/webstore/images),
[listing requirements](https://developer.chrome.com/docs/webstore/program-policies/listing-requirements).

## Package

The store receives `dist/tab-audio-recorder-store.zip`, built by
`node scripts/package.mjs`: it has `manifest.json` at its root, as the store
requires. The archive of the GitHub releases holds a folder instead, for
"Load unpacked". Every release uploads it and submits it for review by itself
(see [publishing.md](publishing.md)); only the first version was uploaded by
hand.
The name, the summary (132 characters at most) and the version come from
`manifest.json`.

## Store listing

**Description**

```text
Tab Audio Recorder saves the audio of the current tab to a file, in one click.

Open the tab you want to record, click the extension icon, then "Start recording this tab". When you stop, the recording is downloaded as an .m4a file to your downloads folder.

FEATURES

• Mute without losing anything: mute or unmute what you hear at any time, with a button or with Alt+Shift+M. The recording always gets the full audio.
• Automatic stop: choose a duration in hours, minutes and seconds. The recording is saved when it runs out, even with the popup closed. It can also close the recorded tab once the file is saved.
• Silence trimming: the silence at the start and at the end of the recording is removed, without re-encoding the audio. A switch turns it off.
• Always visible: a badge on the toolbar icon shows that a recording is running, green when you can hear the tab and red when it is muted.
• Nothing is lost: the file is saved automatically if the recorded tab is closed.

PRIVATE BY DESIGN

Everything happens in your browser. The extension makes no network request, has no account, no analytics and no advertising. Recordings are saved to your computer and nowhere else.

GOOD TO KNOW

• Audio is recorded as AAC, 64 kbit/s, in an .m4a file. On systems without an AAC encoder, such as Linux, it is saved as Opus in an .mp4 file instead.
• Chrome does not let extensions capture its own pages (chrome:// pages and the Chrome Web Store).
• Requires Chrome 126 or later.
• Make sure you have the right to record what you record.

Open source (Apache License 2.0): https://github.com/youcefmegoura/chrome-extension-record-audio
```

**Category**: Tools.

**Language**: English.

**Graphic assets**

| Asset | File | Size |
| --- | --- | --- |
| Store icon | `icons/icon128.png` | 128x128 PNG |
| Screenshot 1 | `store/screenshots/1-start.png` | 1280x800 |
| Screenshot 2 | `store/screenshots/2-mute.png` | 1280x800 |
| Screenshot 3 | `store/screenshots/3-auto-stop.png` | 1280x800 |
| Small promo tile (optional) | `store/promo-small.png` | 440x280 |

The screenshots show the real popup. Regenerate them after a change to it:

```sh
node store/screenshots.mjs
```

**Additional fields**

- Homepage URL: `https://github.com/youcefmegoura/chrome-extension-record-audio`
- Support URL: `https://github.com/youcefmegoura/chrome-extension-record-audio/issues`
- Mature content: no.

## Privacy practices

**Single purpose**

```text
Record the audio of the current browser tab and save it as an audio file on the user's computer.
```

**Permission justifications**

`tabCapture`

```text
Core feature. When the user clicks "Start recording this tab", the extension calls chrome.tabCapture.getMediaStreamId() to capture the audio of that tab, which is then recorded to a file. Nothing is captured before that click, and only audio is requested, never video.
```

`offscreen`

```text
A Manifest V3 service worker cannot use MediaRecorder or the Web Audio API. The extension opens an offscreen document (reason USER_MEDIA) to record the captured stream and to play it back to the user, since Chrome mutes a captured tab. The document is closed once the file has been saved.
```

`downloads`

```text
Saves the finished recording to the user's downloads folder with chrome.downloads.download(), and follows that single download to know when the file is written, so that the recording can be released from memory and a failed save reported to the user. The extension does not read or change any other download.
```

`activeTab`

```text
Gives the extension access to the current tab only when the user clicks its icon, which chrome.tabCapture requires to capture that tab. It is used instead of host permissions, so the extension has no standing access to any website.
```

`storage`

```text
Stores the user's four settings locally (hear the tab while recording, trim silence, automatic stop duration, close the tab once saved), and the state of the recording in progress (recorded tab and download identifiers), because a service worker is suspended when idle and cannot keep state in memory. Nothing is synchronised or sent anywhere.
```

`alarms`

```text
Schedules the automatic stop chosen by the user, and a short safety timer that detects a recording which could not be saved. Alarms are needed because timers do not survive the service worker being suspended.
```

**Remote code**: No, I am not using remote code.

**Data usage**

- Tick **Website content**: the extension captures the audio played by the
  tab the user records. The audio is processed in the browser and saved to the
  user's computer, never transmitted; the store asks for disclosure even when
  data is only handled locally.
- Leave every other category unticked.
- Tick the three certifications: no sale or transfer of user data to third
  parties, no use for purposes unrelated to the single purpose, no use for
  creditworthiness or lending.

**Privacy policy URL**

`https://github.com/youcefmegoura/chrome-extension-record-audio/blob/main/PRIVACY.md`

## Distribution

- Payments: free of charge.
- Visibility: Unlisted.
- Regions: all regions.

## Test instructions

No account is needed, so the username and password fields stay empty.

```text
1. Open any page that plays sound, for example a video.
2. Click the extension icon, then "Start recording this tab".
3. Click "Unmute (hear it)" to hear the tab while it is recorded.
4. Click "Stop and save file": the recording is downloaded to the downloads folder.
```
