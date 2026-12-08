// Type-only DOM global; derive it from fetch's signature to satisfy ESLint no-undef.
type FetchOptions = Parameters<typeof fetch>[1];

/** Preserve the upstream status so routes can surface 429 + Retry-After. */
export class HttpStatusError extends Error {
  constructor(
    public readonly status: number,
    public readonly retryAfter: string | null = null
  ) {
    super(`HTTP ${status}`);
    this.name = 'HttpStatusError';
  }
}

export const fetchWithTimeout = (
  url: string,
  timeoutMs = 10_000,
  init?: FetchOptions
): Promise<Response> => {
  let timeoutId: ReturnType<typeof setTimeout>;

  return Promise.race([
    init === undefined ? fetch(url) : fetch(url, init),
    new Promise<Response>((_, reject) => {
      timeoutId = setTimeout(
        () => reject(new Error('Fetch timeout')),
        timeoutMs
      );
    }),
  ]).finally(() => clearTimeout(timeoutId));
};

const defaultDelay = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

const MAX_RETRY_AFTER_MS = 10_000;

const parseRetryAfterMs = (retryAfter: string | null): number | null => {
  if (!retryAfter) return null;
  const seconds = Number(retryAfter);
  if (!Number.isFinite(seconds) || seconds < 0) return null;
  return Math.min(seconds * 1000, MAX_RETRY_AFTER_MS);
};

export const retryFetch = async (
  url: string,
  maxAttempts = 3,
  delayFunction: (ms: number) => Promise<void> = defaultDelay,
  init?: FetchOptions
): Promise<Response> => {
  let lastError: Error | null = null;

  for (let index = 0; index < maxAttempts; index++) {
    try {
      const response = await fetchWithTimeout(url, 10_000, init);

      if (!response.ok) {
        throw new HttpStatusError(
          response.status,
          response.headers?.get?.('retry-after') ?? null
        );
      }

      return response;
    } catch (error) {
      lastError = error instanceof Error ? error : new Error(String(error));
      if (
        error instanceof HttpStatusError &&
        error.status >= 400 &&
        error.status < 500 &&
        error.status !== 429
      ) {
        throw error;
      }
      if (index === maxAttempts - 1) break;
      const headerDelay =
        error instanceof HttpStatusError &&
        (error.status === 429 || error.status === 503)
          ? parseRetryAfterMs(error.retryAfter)
          : null;
      await delayFunction(headerDelay ?? 2 ** index * 1000);
    }
  }

  // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
  throw lastError!;
};
