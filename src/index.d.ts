export interface LocalWorkerUrl {
  /** A `blob:` URL accepted by `new Worker()`. */
  url: string;
  /**
   * Releases the blob URL. `new Worker(url)` returns synchronously, but the
   * script itself is fetched asynchronously. An immediate synchronous
   * `revoke()` usually works in Chromium; in Safari/WebKit it races worker
   * startup (WebKit Bug 329354: the worker can end up with an opaque origin
   * or fail to load). Prefer revoking after the worker posts its first ready
   * message. Never call `revoke()` before `new Worker(url)`.
   */
  revoke: () => void;
}

export class HttpError extends Error {
  readonly name: 'HttpError';
  /** HTTP status code of the failed script request. */
  status: number;
  /** The requested script URL. */
  url: string;
  constructor(status: number, statusText: string, url: string);
}

export interface GetLocalWorkerUrlOptions {
  /**
   * Aborts the fetch. An `AbortSignal.timeout(ms)` deadline rejects with
   * `TimeoutError` (a `DOMException`); a manual `AbortController.abort()`
   * rejects with `AbortError`, or your custom abort reason.
   */
  signal?: AbortSignal;
}

/**
 * Fetch a cross-origin script and expose it as a same-origin blob URL.
 *
 * Rejects with `TypeError` for invalid input (empty values, relative paths,
 * non-URL strings) or network/CORS failures, `HttpError` for non-2xx
 * responses, `AbortError` when manually aborted, and `TimeoutError` when an
 * `AbortSignal.timeout(ms)` deadline expires.
 */
export function getLocalWorkerUrl(
  originWorkerUrl: string,
  options?: GetLocalWorkerUrlOptions
): Promise<LocalWorkerUrl>;
