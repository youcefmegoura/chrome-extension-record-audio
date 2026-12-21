// Renders the Chrome Web Store images from the real popup:
//   node store/screenshots.mjs
//
// - serves the repository on a local port
// - opens store/frame.html in headless Chrome, once per image; the popup it
//   embeds gets a stub of the `chrome` API that answers with a fixed state
// - writes store/screenshots/*.png (1280x800) and store/promo-small.png (440x280)
//
// Image sizes: https://developer.chrome.com/docs/webstore/images
// Requires Google Chrome or Chromium; set CHROME to its path if it is not found.

import { execFile } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname, extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

// Not execFileSync: it would block the server Chrome is loading the page from.
const run = promisify(execFile);

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const POPUP_PATH = '/src/popup/popup.html';
const CONTENT_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
};
const CHROME_CANDIDATES = [
  process.env.CHROME,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
];

const RECORDING = { status: 'recording', trim: true, closeTab: false, autoStopSeconds: 3600 };

const IMAGES = [
  {
    file: 'screenshots/1-start.png',
    size: [1280, 800],
    title: "Record any tab's audio",
    text: 'One click saves what a tab plays to an .m4a file in your downloads folder.',
    state: { status: 'idle', hear: false, trim: true, closeTab: false, autoStopSeconds: 3600 },
  },
  {
    file: 'screenshots/2-mute.png',
    size: [1280, 800],
    title: 'Mute it, keep recording',
    text: 'Muting only changes what you hear. The file always gets the full audio.',
    state: { ...RECORDING, hear: false },
  },
  {
    file: 'screenshots/3-auto-stop.png',
    size: [1280, 800],
    title: 'Stop automatically',
    text: 'Choose a duration: the recording is saved when it runs out, even with the popup closed.',
    state: { ...RECORDING, hear: true, closeTab: true, stopInSeconds: 2700 },
  },
  {
    file: 'promo-small.png',
    size: [440, 280],
    layout: 'tile',
    text: "Record a tab's audio to a file",
  },
];

// Stands in for the service worker: every request gets the state from the URL.
const CHROME_STUB = `<script>
  const state = JSON.parse(new URLSearchParams(location.search).get('state') ?? '{}');
  if (state.stopInSeconds) state.stopAt = Date.now() + state.stopInSeconds * 1000;
  window.chrome = {
    runtime: { sendMessage: async () => state, onMessage: { addListener() {} } },
    tabs: { query: async () => [] },
  };
</script>`;

function findChrome() {
  const chrome = CHROME_CANDIDATES.find((path) => path && existsSync(path));
  if (!chrome) throw new Error('Chrome not found: set CHROME to the path of its binary.');
  return chrome;
}

function serve(request, response) {
  const { pathname } = new URL(request.url, 'http://localhost');
  const path = join(root, normalize(pathname));
  if (!path.startsWith(root) || !existsSync(path)) {
    response.writeHead(404).end();
    return;
  }
  let body = readFileSync(path);
  if (pathname === POPUP_PATH) {
    body = body.toString().replace('<script type="module"', `${CHROME_STUB}\n    <script type="module"`);
  }
  response.writeHead(200, { 'Content-Type': CONTENT_TYPES[extname(path)] ?? 'application/octet-stream' });
  response.end(body);
}

async function render(chrome, port, { file, size, layout = 'shot', title = '', text = '', state = {} }) {
  const query = new URLSearchParams({ layout, title, text, state: JSON.stringify(state) });
  await run(
    chrome,
    [
      '--headless=new',
      '--hide-scrollbars',
      '--force-device-scale-factor=1',
      '--lang=en-US',
      `--window-size=${size.join(',')}`,
      // Lets the popup load its modules and render before the capture.
      '--virtual-time-budget=3000',
      `--screenshot=${join(root, 'store', file)}`,
      `http://localhost:${port}/store/frame.html?${query}`,
    ],
    { timeout: 60_000 },
  );
  console.log(`Rendered store/${file}.`);
}

const server = createServer(serve).listen(0, 'localhost', async () => {
  try {
    const chrome = findChrome();
    for (const image of IMAGES) await render(chrome, server.address().port, image);
  } catch (err) {
    console.error(err.message);
    process.exitCode = 1;
  } finally {
    server.close();
  }
});
