# cross-domain-worker-url

Load a cross-origin worker script via a same-origin `blob:` URL.

`new Worker(url)` only accepts same-origin URLs, so a remote script throws:

```js
// Page on https://a.com:
const worker = new Worker('https://b.com/worker.js');
// Uncaught SecurityError: Failed to construct 'Worker':
// Script at 'https://b.com/worker.js' cannot be accessed from origin 'https://a.com'.
```

This library fetches the script text and wraps it in a `blob:` URL that the
Worker constructor accepts. This remains the standard workaround in all major
browsers (Chrome, Firefox, Safari).

## Install

```sh
npm install cross-domain-worker-url
```

ESM-only, no build step, zero runtime dependencies. Requires a runtime with
`fetch`, `Blob`, and `URL.createObjectURL` (all modern browsers; unit tests
need Node.js >= 20). TypeScript types are included.

## Usage

```js
import { getLocalWorkerUrl } from 'cross-domain-worker-url';

const { url, revoke } = await getLocalWorkerUrl('https://b.com/worker.js', {
  signal: AbortSignal.timeout(5000), // optional
});
const worker = new Worker(url);

// Recommended: revoke once the worker signals it is up (e.g. its first message).
worker.addEventListener('message', () => revoke(), { once: true });
```

`new Worker(url)` returns synchronously, but the script itself is fetched
asynchronously. Revoking synchronously right after construction usually works
in Chromium; in Safari/WebKit it races worker startup (WebKit Bug 329354 — the
worker can end up with an opaque origin or fail to load). The robust pattern
is the `once: true` listener above, or revoking once startup is otherwise
confirmed. Never call `revoke()` **before** `new Worker(url)` — that breaks
worker startup outright — and never skip it (the blob URL then leaks until
document unload).

### API

#### `getLocalWorkerUrl(originWorkerUrl, options?) → Promise<{ url, revoke }>`

- `originWorkerUrl` — absolute URL of the worker script. Empty values,
  relative paths (`'/worker.js'`, `'./worker.js'`), and non-URL strings are
  rejected with `TypeError` before any network request.
- `options.signal` — optional `AbortSignal` to cancel the fetch.
- Resolves with:
  - `url` — a `blob:` URL accepted by `new Worker()`.
  - `revoke()` — releases the blob URL (timing: see Usage).

Errors:

| Error | Cause |
| --- | --- |
| `TypeError` | Invalid input (empty value, relative path, not a URL), network failure, or CORS rejection |
| `HttpError` (`err.status`, `err.url`) | Non-2xx response (404, 500, …) |
| `AbortError` | A manual `AbortController.abort()` (or your custom abort reason) |
| `TimeoutError` (`DOMException`) | An `AbortSignal.timeout(ms)` deadline expired |

```js
import { getLocalWorkerUrl, HttpError } from 'cross-domain-worker-url';

try {
  const { url, revoke } = await getLocalWorkerUrl(scriptUrl);
  // ...
} catch (err) {
  if (err instanceof HttpError) {
    console.error(`Script request failed: ${err.status}`);
  } else if (err.name === 'TimeoutError') {
    console.error('Script fetch timed out');
  } else if (err.name === 'AbortError') {
    console.error('Script fetch aborted');
  } else {
    console.error('Invalid input or network/CORS failure:', err);
  }
}
```

## Important caveats

1. **CORS is still required.** This bypasses the Worker same-origin rule, not
   CORS. The script server must send `Access-Control-Allow-Origin`. Without
   it, the fetch fails.
2. **Relative paths break inside the worker.** The worker's base URL becomes
   the opaque `blob:` URL, so `importScripts('./dep.js')` and
   `new URL('x', import.meta.url)` no longer resolve against the original
   origin. Use absolute URLs or a pre-bundled script. The same applies to
   static `import` in module workers (`new Worker(url, { type: 'module' })`).
3. **The worker's origin changes.** The blob worker runs with your page's
   origin, not the script host's origin — relative `fetch()` calls inside the
   worker now hit your origin.
4. **CSP must allow it.** A strict Content-Security-Policy needs
   `worker-src blob:` (or a permissive fallback chain) and `connect-src`
   covering the script host. Sites enforcing Trusted Types may block string
   URLs entirely. If the page enables COEP
   (`Cross-Origin-Embedder-Policy: require-corp`), the cross-origin script
   still needs CORP/CORS headers — this library does not bypass COEP.
5. **Unit tests run in Node only.** They pin input validation, non-2xx
   handling, network error passthrough, abort/timeout semantics, and the
   blob/revoke handle. Browser runtime behavior — CORS, CSP, COEP, and the
   Safari/WebKit revoke race — is documented here but not covered by the
   automated suite; verify in a real browser if your deployment depends on it.

## Which approach?

| Situation | Use |
| --- | --- |
| You bundle your own worker code | Your bundler: Webpack 5 `new Worker(new URL(...))`, Vite `?worker` imports |
| Remote script, server sends CORS headers | This library (fetch + blob) |
| Remote script, **no CORS**, classic worker OK | Monaco-style `importScripts('<absolute url>')` blob wrapper — no CORS needed. Interpolate the URL with `JSON.stringify(absoluteUrl)` to prevent quote/backslash injection. Limits: classic workers only; CSP `script-src` must allow the script host; with COEP (`require-corp`) the script still needs CORP/CORS headers; errors inside a cross-origin `no-cors` script are masked as `"Script error."` |
| Module worker with relative imports | Pre-bundle or rewrite to absolute URLs first; blob base URL breaks relative resolution |
| Strict CSP / Trusted Types / COEP, cannot relax | Self-host the script same-origin |

Compared to alternatives:

- **[remote-web-worker](https://github.com/jantimon/remote-web-worker)** — patches `new Worker()` globally, classic workers only, unmaintained since 2022. This library is the explicit-handle, ESM, typed, tested alternative.
- **Monaco / pdf.js / ffmpeg.wasm** — already ship their own cross-origin wrapper internally; you do not need this library when using them.
- **Copying the snippet yourself** — perfectly fine. If you do, keep the absolute URL validation, the `res.ok` check, and the revoke handle, and read the caveats above; they are the part people get wrong.

## Upgrading from 0.0.x

0.1.0 ships two breaking changes from 0.0.5:

1. **ESM-only.** 0.0.x was CommonJS
   (`const { getLocalWorkerUrl } = require('cross-domain-worker-url')`).
   0.1.0 is an ES module:

   ```js
   import { getLocalWorkerUrl } from 'cross-domain-worker-url';
   ```

2. **The return value changed** from a `string` (the blob URL) to
   `{ url, revoke }`:

   ```js
   // 0.0.x
   const url = await getLocalWorkerUrl('https://b.com/worker.js');
   const worker = new Worker(url);

   // 0.1.0
   const { url, revoke } = await getLocalWorkerUrl('https://b.com/worker.js');
   const worker = new Worker(url);
   // call revoke() as shown in Usage
   ```

## For AI agents

- Install the bundled agent skill:
  `npx skills add huaxiabuluo/cross-domain-worker-url`.
- The npm package ships `skills/cross-domain-worker-url/SKILL.md` with
  self-contained `references/` (implementation + test template) and
  `llms.txt`, so `skills-npm` / `skillpm` and similar tools discover them
  under `node_modules/*/skills/*/SKILL.md`.
- `context7.json` at the repo root provides usage rules for
  [Context7](https://context7.com) indexing.
- [`llms.txt`](./llms.txt) — machine-readable API summary and decision tree.
- [`skills/cross-domain-worker-url/SKILL.md`](./skills/cross-domain-worker-url/SKILL.md) — agent skill: variant decision tree, non-negotiable caveats, verification steps.

## Development

```sh
npm install
npm run check   # eslint + unit tests (node --test, Node.js >= 20, no browser needed)
```

## License

[MIT](./LICENSE)
