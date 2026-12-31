/**
 * Load a cross-origin worker script as a same-origin `blob:` URL.
 *
 * `new Worker(url)` only accepts same-origin URLs. This module fetches the
 * script text (the remote server must send CORS headers) and wraps it in a
 * blob URL that the Worker constructor accepts.
 *
 * @module cross-domain-worker-url
 */

/**
 * Thrown when the script request completes with a non-2xx status.
 * Without this check, an error page (e.g. 404 HTML) would be packaged as
 * JavaScript and only fail later inside the worker as a SyntaxError.
 */
export class HttpError extends Error {
  /**
   * @param {number} status HTTP status code.
   * @param {string} statusText HTTP status text.
   * @param {string} url The requested script URL.
   */
  constructor(status, statusText, url) {
    super(`Failed to fetch worker script "${url}": ${status} ${statusText}`);
    this.name = 'HttpError';
    this.status = status;
    this.url = url;
  }
}

/**
 * @typedef {object} LocalWorkerUrl
 * @property {string} url A `blob:` URL accepted by `new Worker()`.
 * @property {() => void} revoke Releases the blob URL. `new Worker(url)`
 *   returns synchronously, but the script itself is fetched asynchronously.
 *   Calling `revoke()` synchronously right after construction usually works
 *   in Chromium; in Safari/WebKit it races worker startup (WebKit Bug 329354:
 *   the worker can end up with an opaque origin or fail to load). Prefer
 *   revoking after the worker posts its first ready message, or once startup
 *   is confirmed. Never call `revoke()` before `new Worker(url)` — that
 *   breaks startup outright — and never skip it: keeping the URL alive leaks
 *   memory until the document is unloaded.
 */

/**
 * Fetch a cross-origin script and expose it as a same-origin blob URL.
 *
 * Caveats:
 * - The remote server must allow CORS (`Access-Control-Allow-Origin`).
 * - Inside the worker, the base URL is the opaque `blob:` URL, so relative
 *   `importScripts()` / `import.meta.url` paths do not resolve against the
 *   original origin. Use absolute URLs or a pre-bundled script.
 * - The worker runs with the page's origin, not the script's origin.
 * - A strict CSP needs `worker-src blob:` and `connect-src` for the fetch.
 *
 * @param {string} originWorkerUrl Absolute URL of the worker script. Empty
 *   values, relative paths, and non-URL strings throw a `TypeError` before
 *   any network request.
 * @param {object} [options]
 * @param {AbortSignal} [options.signal] Aborts the fetch. An
 *   `AbortSignal.timeout(ms)` deadline rejects with `TimeoutError` (a
 *   `DOMException`); a manual `AbortController.abort()` rejects with
 *   `AbortError`, or your custom abort reason.
 * @returns {Promise<LocalWorkerUrl>} Resolves with the blob URL and a revoke
 *   handle. Rejects with `TypeError` for invalid input or network/CORS
 *   failures, `HttpError` for non-2xx responses, `AbortError` when manually
 *   aborted, and `TimeoutError` when an `AbortSignal.timeout(ms)` deadline
 *   expires.
 */
export const getLocalWorkerUrl = async (originWorkerUrl, { signal } = {}) => {
  if (typeof originWorkerUrl !== 'string' || originWorkerUrl.trim() === '') {
    throw new TypeError('originWorkerUrl must be a non-empty string');
  }
  try {
    // Single-argument `new URL` rejects relative input consistently in Node
    // and browsers; `fetch` alone would resolve it against different bases.
    new URL(originWorkerUrl);
  } catch {
    throw new TypeError('originWorkerUrl must be a valid absolute URL');
  }

  const response = await fetch(originWorkerUrl, { signal });
  if (!response.ok) {
    throw new HttpError(response.status, response.statusText, originWorkerUrl);
  }

  const code = await response.text();
  const url = URL.createObjectURL(
    new Blob([code], { type: 'application/javascript' })
  );

  return {
    url,
    revoke: () => URL.revokeObjectURL(url),
  };
};
