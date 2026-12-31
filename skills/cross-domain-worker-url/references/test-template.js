// Self-contained node --test template for the fetch+blob cross-origin worker
// loader. Copy this file together with implementation.js into your project,
// adjust the import below (e.g. './implementation.js' or the npm package
// 'cross-domain-worker-url'), and run `node --test` (Node.js >= 20).
//
// Runs in Node (no browser): covers input validation, non-2xx handling,
// network error passthrough, abort/timeout semantics, and the Blob/revoke
// handle. Browser runtime boundaries — CORS, CSP, COEP, and the Safari/WebKit
// blob-worker revoke race — need verification in a real browser.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout, clearTimeout } from 'node:timers';
import { getLocalWorkerUrl, HttpError } from './implementation.js';

const SCRIPT_URL = 'https://cdn.example.com/worker.js';
const CODE = 'self.onmessage = () => {};';

test('resolves with a blob URL wrapping the fetched script', async (t) => {
  let capturedBlob;
  t.mock.method(URL, 'createObjectURL', (blob) => {
    capturedBlob = blob;
    return 'blob:https://example.com/mock-uuid';
  });
  const revoked = [];
  t.mock.method(URL, 'revokeObjectURL', (url) => revoked.push(url));
  t.mock.method(globalThis, 'fetch', async () => new Response(CODE));

  const { url, revoke } = await getLocalWorkerUrl(SCRIPT_URL);

  assert.equal(url, 'blob:https://example.com/mock-uuid');
  assert.equal(await capturedBlob.text(), CODE);
  assert.equal(capturedBlob.type, 'application/javascript');
  revoke();
  assert.deepEqual(revoked, [url]);
});

test('rejects with HttpError on non-2xx responses', async (t) => {
  t.mock.method(
    globalThis,
    'fetch',
    async () => new Response('Not Found', { status: 404, statusText: 'Not Found' })
  );

  await assert.rejects(getLocalWorkerUrl(SCRIPT_URL), (err) => {
    assert.ok(err instanceof HttpError);
    assert.equal(err.name, 'HttpError');
    assert.equal(err.status, 404);
    assert.equal(err.url, SCRIPT_URL);
    return true;
  });
});

test('propagates network/CORS failures from fetch', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => {
    throw new TypeError('Failed to fetch');
  });

  await assert.rejects(getLocalWorkerUrl(SCRIPT_URL), TypeError);
});

test('rejects invalid input without calling fetch', async (t) => {
  const fetchMock = t.mock.method(globalThis, 'fetch', async () => new Response(CODE));

  for (const bad of ['', '   ', null, undefined, 42]) {
    await assert.rejects(getLocalWorkerUrl(bad), TypeError);
  }
  assert.equal(fetchMock.mock.callCount(), 0);
});

test('forwards the abort signal to fetch', async (t) => {
  const controller = new AbortController();
  let received;
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    received = options.signal;
    return new Response(CODE);
  });

  await getLocalWorkerUrl(SCRIPT_URL, { signal: controller.signal });
  assert.equal(received, controller.signal);
});

test('rejects with AbortError when the signal is already aborted', async () => {
  await assert.rejects(
    getLocalWorkerUrl(SCRIPT_URL, { signal: AbortSignal.abort() }),
    { name: 'AbortError' }
  );
});

test('creates a real blob URL and revoke is idempotent', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => new Response(CODE));

  const { url, revoke } = await getLocalWorkerUrl(SCRIPT_URL);
  assert.match(url, /^blob:/);
  revoke();
  revoke();
});

test('rejects relative paths and non-URL strings without calling fetch', async (t) => {
  const fetchMock = t.mock.method(globalThis, 'fetch', async () => new Response(CODE));

  for (const bad of ['/worker.js', './worker.js', 'not-a-url']) {
    await assert.rejects(getLocalWorkerUrl(bad), (err) => {
      assert.ok(err instanceof TypeError);
      assert.equal(err.message, 'originWorkerUrl must be a valid absolute URL');
      return true;
    });
  }
  assert.equal(fetchMock.mock.callCount(), 0);
});

test('rejects with TimeoutError when AbortSignal.timeout expires', async (t) => {
  // AbortSignal.timeout() uses an unref'd timer and the mocked fetch holds no
  // socket, so keep the event loop alive until the signal fires.
  const keepAlive = setTimeout(() => {}, 1000);
  t.after(() => clearTimeout(keepAlive));

  t.mock.method(
    globalThis,
    'fetch',
    (url, options) =>
      new Promise((resolve, reject) => {
        if (options.signal.aborted) {
          reject(options.signal.reason);
          return;
        }
        options.signal.addEventListener(
          'abort',
          () => reject(options.signal.reason),
          { once: true }
        );
      })
  );

  await assert.rejects(
    getLocalWorkerUrl(SCRIPT_URL, { signal: AbortSignal.timeout(1) }),
    { name: 'TimeoutError' }
  );
});
