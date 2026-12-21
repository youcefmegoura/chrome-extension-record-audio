// Uploads a packaged version to the Chrome Web Store and submits it for review:
//   node scripts/publish-store.mjs dist/tab-audio-recorder-store.zip
//
// Once the review passes, the store publishes the version by itself.
//
// Uses the Chrome Web Store API v2, with no dependency:
// https://developer.chrome.com/docs/webstore/using-api
//
// Environment:
// - CWS_PUBLISHER_ID: the publisher id, shown in the Developer Dashboard
// - CWS_EXTENSION_ID: the 32-character id of the extension
// - CWS_ACCESS_TOKEN: an OAuth 2.0 access token with the scope
//   https://www.googleapis.com/auth/chromewebstore (the release workflow gets
//   one for a service account, see store/publishing.md)

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const API = 'https://chromewebstore.googleapis.com';
const POLL_INTERVAL_MS = 2_000;
const POLL_TIMEOUT_MS = 5 * 60_000;

/**
 * A client for one item of the store.
 * `fetch` and `sleep` can be replaced in tests.
 */
export function createStoreClient({
  publisherId,
  extensionId,
  accessToken,
  fetch = globalThis.fetch,
  sleep = (ms) => new Promise((done) => setTimeout(done, ms)),
}) {
  const item = `publishers/${publisherId}/items/${extensionId}`;

  async function call(method, path, { body, contentType } = {}) {
    const response = await fetch(`${API}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${accessToken}`,
        ...(contentType ? { 'Content-Type': contentType } : {}),
      },
      body,
    });
    const text = await response.text();
    if (!response.ok) {
      throw new Error(`${method} ${path} failed (${response.status}): ${text}`);
    }
    return text ? JSON.parse(text) : {};
  }

  const fetchStatus = () => call('GET', `/v2/${item}:fetchStatus`);

  /** The store accepts no upload while a version waits for its review. */
  async function cancelPendingReview() {
    const status = await fetchStatus();
    if (status.submittedItemRevisionStatus?.state !== 'PENDING_REVIEW') return false;
    await call('POST', `/v2/${item}:cancelSubmission`);
    return true;
  }

  async function waitForUpload() {
    for (let waited = 0; waited < POLL_TIMEOUT_MS; waited += POLL_INTERVAL_MS) {
      await sleep(POLL_INTERVAL_MS);
      const { lastAsyncUploadState: state } = await fetchStatus();
      if (state !== 'IN_PROGRESS') return state;
    }
    return 'IN_PROGRESS';
  }

  async function upload(zip) {
    const result = await call('POST', `/upload/v2/${item}:upload`, {
      body: zip,
      contentType: 'application/zip',
    });
    const state = result.uploadState === 'IN_PROGRESS' ? await waitForUpload() : result.uploadState;
    if (state !== 'SUCCEEDED') {
      throw new Error(`The upload did not succeed (state: ${state}).`);
    }
    return result;
  }

  /** Submits the uploaded version; it goes live as soon as it is approved. */
  const submit = () =>
    call('POST', `/v2/${item}:publish`, {
      body: JSON.stringify({ publishType: 'DEFAULT_PUBLISH' }),
      contentType: 'application/json',
    });

  return { cancelPendingReview, upload, submit };
}

export async function publish(client, zip, log = console.log) {
  if (await client.cancelPendingReview()) {
    log('Cancelled the version that was waiting for review: this one replaces it.');
  }
  const uploaded = await client.upload(zip);
  log(`Uploaded version ${uploaded.crxVersion ?? '(unknown)'}.`);
  const submitted = await client.submit();
  for (const warning of submitted.warningInfo?.warnings ?? []) {
    log(`Warning (${warning.reason}): ${warning.description}`);
  }
  log(`Submitted; the store reports the state ${submitted.state}.`);
  return submitted;
}

function requiredEnv(name) {
  const value = process.env[name];
  if (!value) throw new Error(`The environment variable ${name} is not set.`);
  return value;
}

async function main() {
  const [zipPath] = process.argv.slice(2);
  if (!zipPath) throw new Error('Usage: node scripts/publish-store.mjs <archive.zip>');
  const client = createStoreClient({
    publisherId: requiredEnv('CWS_PUBLISHER_ID'),
    extensionId: requiredEnv('CWS_EXTENSION_ID'),
    accessToken: requiredEnv('CWS_ACCESS_TOKEN'),
  });
  await publish(client, readFileSync(zipPath));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
}
