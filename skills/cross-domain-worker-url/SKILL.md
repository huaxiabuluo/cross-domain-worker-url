---
name: cross-domain-worker-url
description: "Load cross-origin / cross-domain Web Worker scripts in the browser. Use when new Worker() throws \"SecurityError: Failed to construct 'Worker': Script at 'https://b.com/worker.js' cannot be accessed from origin 'https://a.com'.\" for a CDN or other-origin script, when a cross-origin worker needs a blob: URL workaround, when choosing importScripts vs CORS fetch, or when CSP worker-src blob: / connect-src / script-src, COEP require-corp, Trusted Types, Safari/WebKit blob-worker revoke() races, or \"Script error.\" masking come up. Ships a decision tree, a zero-dependency ESM implementation (references/implementation.js), a self-contained node --test template (references/test-template.js), and error semantics (TypeError, HttpError, TimeoutError vs AbortError)."
---

# Cross-origin worker loading

`new Worker(url)` only accepts same-origin URLs. A remote script on another
origin or CDN throws `SecurityError: Failed to construct 'Worker': Script at
'https://b.com/worker.js' cannot be accessed from origin 'https://a.com'.`
Pick the variant before writing code — do not guess.

## Decision tree

1. **Remote server sends CORS headers?** Use the fetch + blob loader. Copy
   `./references/implementation.js` verbatim — it is zero-dependency ESM;
   keep the non-2xx `HttpError` check and the revoke handle, do not strip
   them — or install the `cross-domain-worker-url` npm package. Works for
   classic and self-contained module workers.

   ```js
   import { getLocalWorkerUrl } from './implementation.js';

   const { url, revoke } = await getLocalWorkerUrl(absoluteScriptUrl, {
     signal: AbortSignal.timeout(5000),
   });
   const worker = new Worker(url);
   // Revoke once the worker is actually up:
   worker.addEventListener('message', () => revoke(), { once: true });
   ```

   Port `./references/test-template.js`, adjust its import path, and run it
   with `node --test` (Node.js >= 20, no browser needed).

2. **No CORS, classic worker acceptable?** importScripts wrapper (no CORS
   needed):

   ```js
   const wrapper = `importScripts(${JSON.stringify(absoluteUrl)});`;
   const blobUrl = URL.createObjectURL(new Blob([wrapper], { type: 'application/javascript' }));
   const worker = new Worker(blobUrl);
   // Revoke only after the worker's first ready message:
   worker.addEventListener('message', () => URL.revokeObjectURL(blobUrl), { once: true });
   ```

   `JSON.stringify(absoluteUrl)` prevents quote/backslash injection into the
   generated wrapper script. The URL must be absolute. Revoke only after the
   first ready message — revoking synchronously right after
   `new Worker(blobUrl)` races startup in Safari/WebKit (WebKit Bug 329354);
   revoking before construction breaks startup outright.

3. **Module worker with relative imports?** Neither variant resolves relative
   paths — the blob base URL is opaque, so relative `import`, `importScripts`,
   and `import.meta.url` no longer resolve against the script origin.
   Pre-bundle or rewrite to absolute URLs first.

4. **Strict CSP, COEP, or Trusted Types?** If `worker-src` does not allow
   `blob:`, or Trusted Types policies block string blob URLs, or the page
   sends `Cross-Origin-Embedder-Policy: require-corp` and the script lacks
   CORP/CORS headers — both variants are blocked. Self-host the script
   same-origin.

## Error semantics (fetch variant)

| Error | Trigger |
| --- | --- |
| `TypeError` | Empty input, relative path (`'/worker.js'`), not a URL, network failure, CORS rejection |
| `HttpError` (`.status`, `.url`) | Non-2xx response (404, 500, …) — never package an error page as JS |
| `AbortError` | Manual `AbortController.abort()`, or your custom abort reason |
| `TimeoutError` (`DOMException`) | `AbortSignal.timeout(ms)` deadline expired |

## Non-negotiable browser boundaries

- The fetch variant bypasses the Worker same-origin rule, NOT CORS.
- The blob worker inherits the page's origin — relative `fetch()` inside it
  hits the page origin, not the script host.
- CSP: fetch variant needs `worker-src blob:` plus `connect-src` for the
  script host; importScripts variant needs `script-src` to allow the script
  host.
- COEP (`require-corp`): cross-origin scripts without CORP/CORS headers stay
  blocked in both variants.
- Trusted Types policies may block string blob URLs entirely.
- In the importScripts variant, errors from cross-origin `no-cors` scripts
  are masked as `"Script error."` — expect no useful stack traces.
- Revoke timing: `new Worker(url)` returns before the script finishes
  loading. A synchronous revoke right after construction usually works in
  Chromium but races startup in Safari/WebKit (WebKit Bug 329354: opaque
  origin or load failure). Revoke after the worker's first ready message,
  never before construction, and never skip it (memory leak until document
  unload).

## Verification

Copy `./references/implementation.js` and `./references/test-template.js`
into the target project, adjust the template's import path, and run
`node --test` (Node.js >= 20). The template covers blob wrapping, `HttpError`
on non-2xx, network failure passthrough, input validation (empty values,
relative paths, non-URL strings), signal forwarding, an already-aborted
signal, `TimeoutError` from `AbortSignal.timeout`, and idempotent revoke.
CORS, CSP, COEP, and the Safari/WebKit revoke race need a real browser check.
