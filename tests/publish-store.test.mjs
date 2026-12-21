import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createStoreClient, publish } from '../scripts/publish-store.mjs';

const ITEM = 'publishers/pub/items/ext';

/** A fetch that answers each "METHOD path" from `routes` and records the calls. */
function fakeStore(routes) {
  const calls = [];
  const fetch = async (url, { method, headers, body }) => {
    const key = `${method} ${new URL(url).pathname}`;
    calls.push({ key, headers, body });
    const answers = routes[key];
    if (!answers?.length) return new Response(`no route for ${key}`, { status: 404 });
    const answer = answers.length > 1 ? answers.shift() : answers[0];
    return new Response(JSON.stringify(answer.body ?? {}), { status: answer.status ?? 200 });
  };
  const client = createStoreClient({
    publisherId: 'pub',
    extensionId: 'ext',
    accessToken: 'token',
    fetch,
    sleep: async () => {},
  });
  return { client, calls, keys: () => calls.map((call) => call.key) };
}

const silent = () => {};

test('uploads the archive, then submits it for automatic publication', async () => {
  const store = fakeStore({
    [`GET /v2/${ITEM}:fetchStatus`]: [{ body: {} }],
    [`POST /upload/v2/${ITEM}:upload`]: [{ body: { uploadState: 'SUCCEEDED', crxVersion: '1.7.0' } }],
    [`POST /v2/${ITEM}:publish`]: [{ body: { state: 'PENDING_REVIEW' } }],
  });

  const result = await publish(store.client, Buffer.from('zip'), silent);

  assert.equal(result.state, 'PENDING_REVIEW');
  assert.deepEqual(store.keys(), [
    `GET /v2/${ITEM}:fetchStatus`,
    `POST /upload/v2/${ITEM}:upload`,
    `POST /v2/${ITEM}:publish`,
  ]);
  const [, upload, submit] = store.calls;
  assert.equal(upload.headers.Authorization, 'Bearer token');
  assert.deepEqual(upload.body, Buffer.from('zip'));
  assert.deepEqual(JSON.parse(submit.body), { publishType: 'DEFAULT_PUBLISH' });
});

test('cancels a version waiting for review before uploading', async () => {
  const store = fakeStore({
    [`GET /v2/${ITEM}:fetchStatus`]: [
      { body: { submittedItemRevisionStatus: { state: 'PENDING_REVIEW' } } },
    ],
    [`POST /v2/${ITEM}:cancelSubmission`]: [{ body: {} }],
    [`POST /upload/v2/${ITEM}:upload`]: [{ body: { uploadState: 'SUCCEEDED' } }],
    [`POST /v2/${ITEM}:publish`]: [{ body: { state: 'PENDING_REVIEW' } }],
  });

  await publish(store.client, Buffer.from('zip'), silent);

  assert.deepEqual(store.keys().slice(0, 3), [
    `GET /v2/${ITEM}:fetchStatus`,
    `POST /v2/${ITEM}:cancelSubmission`,
    `POST /upload/v2/${ITEM}:upload`,
  ]);
});

test('waits for an upload that the store processes asynchronously', async () => {
  const store = fakeStore({
    [`GET /v2/${ITEM}:fetchStatus`]: [
      { body: {} },
      { body: { lastAsyncUploadState: 'IN_PROGRESS' } },
      { body: { lastAsyncUploadState: 'SUCCEEDED' } },
    ],
    [`POST /upload/v2/${ITEM}:upload`]: [{ body: { uploadState: 'IN_PROGRESS' } }],
    [`POST /v2/${ITEM}:publish`]: [{ body: { state: 'PENDING_REVIEW' } }],
  });

  await publish(store.client, Buffer.from('zip'), silent);

  assert.equal(store.keys().at(-1), `POST /v2/${ITEM}:publish`);
});

test('does not submit an upload that failed', async () => {
  const store = fakeStore({
    [`GET /v2/${ITEM}:fetchStatus`]: [{ body: {} }],
    [`POST /upload/v2/${ITEM}:upload`]: [{ body: { uploadState: 'FAILED' } }],
  });

  await assert.rejects(publish(store.client, Buffer.from('zip'), silent), /state: FAILED/);
  assert.ok(!store.keys().includes(`POST /v2/${ITEM}:publish`));
});

test('reports the answer of the store when a request is refused', async () => {
  const store = fakeStore({
    [`GET /v2/${ITEM}:fetchStatus`]: [{ status: 403, body: { error: { message: 'denied' } } }],
  });

  await assert.rejects(publish(store.client, Buffer.from('zip'), silent), /403.*denied/);
});
