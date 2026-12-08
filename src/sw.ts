import { defaultCache } from '@serwist/next/worker';
import type { PrecacheEntry, SerwistGlobalConfig } from 'serwist';
import {
  CacheableResponsePlugin,
  CacheFirst,
  ExpirationPlugin,
  type HandlerCallbackOptions,
  NetworkFirst,
  NetworkOnly,
  RangeRequestsPlugin,
  Serwist,
} from 'serwist';

declare global {
  interface WorkerGlobalScope extends SerwistGlobalConfig {
    __SW_MANIFEST: (PrecacheEntry | string)[] | undefined;
  }
}

declare const self: ServiceWorkerGlobalScope;

const OFFLINE_CACHE = 'quran-offline-downloads';
const AUDIO_RUNTIME_CACHE = 'quran-audio-v2';
const LEGACY_AUDIO_RUNTIME_CACHE = 'quran-audio';

function isQuranAudioUrl(url: URL): boolean {
  if (
    url.hostname.endsWith('.mp3quran.net') &&
    /^server\d+$/.test(url.hostname.split('.')[0]) &&
    /\/\d+\.mp3$/.test(url.pathname)
  ) {
    return true;
  }
  // MP3Quran v3 now serves most recitations from cdn.mp3quran.net, not
  // server15.mp3quran.net. v4 also exposes .opus files from the same CDN.
  if (
    url.hostname === 'cdn.mp3quran.net' &&
    url.pathname.startsWith('/audio/') &&
    /\.(mp3|opus)$/i.test(url.pathname)
  ) {
    return true;
  }
  if (url.hostname === 'itqan.dev' || url.hostname.endsWith('.itqan.dev')) {
    return true;
  }
  return false;
}

// Unified audio handler: check explicit downloads cache first,
// then fall through to CacheFirst runtime strategy.
// RangeRequestsPlugin serves 206 slices from a full cached response so
// offline seeking works once a surah has been downloaded.
const offlineAudioCacheFirst = new CacheFirst({
  cacheName: OFFLINE_CACHE,
  plugins: [
    new RangeRequestsPlugin(),
    new CacheableResponsePlugin({
      statuses: [200],
    }),
  ],
});

const audioCacheFirst = new CacheFirst({
  cacheName: AUDIO_RUNTIME_CACHE,
  plugins: [
    new RangeRequestsPlugin(),
    new ExpirationPlugin({
      maxEntries: 300,
      maxAgeSeconds: 90 * 24 * 60 * 60, // 90 days
    }),
    new CacheableResponsePlugin({
      statuses: [200],
    }),
  ],
});

const quranAudioCache = {
  matcher: ({ url }: { url: URL }) => {
    if (isQuranAudioUrl(url)) return true;

    // Qurani.ai audio CDN (full-surah and verse-by-verse audio files)
    if (
      url.hostname === 'quranhub.b-cdn.net' &&
      (url.pathname.startsWith('/quran/audio/surah/') ||
        url.pathname.startsWith('/quran/audio/versebyverse/')) &&
      /\.mp3$/i.test(url.pathname)
    ) {
      return true;
    }

    // Quran Foundation audio CDN
    return url.hostname.endsWith('quranicaudio.com');
  },
  handler: {
    handle: async (options: HandlerCallbackOptions) => {
      const offlineCache = await caches.open(OFFLINE_CACHE);
      const offlineHit = await offlineCache.match(options.request);
      if (offlineHit) return offlineAudioCacheFirst.handle(options);

      return audioCacheFirst.handle(options);
    },
  },
};

const recitersNetworkFirst = new NetworkFirst({
  // v2 invalidates the poisoned cache that served one language/source for
  // every request.
  cacheName: 'api-reciters-v3',
  // The catalog can take >20 s on a cold server; a 3 s timeout guarantees a
  // stale fallback.
  networkTimeoutSeconds: 30,
  plugins: [
    new ExpirationPlugin({
      maxEntries: 50,
      maxAgeSeconds: 30 * 24 * 60 * 60,
    }),
    new CacheableResponsePlugin({
      statuses: [200],
    }),
  ],
});

// Reciters catalog: serve from cache immediately, revalidate in background.
// 30-day TTL keeps catalog usable offline for extended periods.
const apiRecitersCache = {
  matcher: ({ url }: { url: URL }) => url.pathname.startsWith('/api/reciters'),
  handler: {
    handle: async (options: HandlerCallbackOptions) => {
      try {
        const response = await recitersNetworkFirst.handle(options);
        if (response && response.ok) return response;
      } catch {
        // Network failed or timeout, check cache fallbacks
      }
      const apiCache = await caches.open('api-reciters-v3');
      // Exact URL only. Falling back to any cached /api/reciters entry served
      // the wrong language, sources, and even the list for a detail request.
      const directMatch = await apiCache.match(options.request);
      if (directMatch) return directMatch;
      return Response.error();
    },
  },
};

// Cache the CSS, JavaScript, fonts, and images requested by the app shell.
// The offline document is stored separately, so its subresources need an
// explicit runtime strategy as well.
const appAssetsCache = {
  matcher: ({ url }: { url: URL }) =>
    url.origin === self.location.origin &&
    (url.pathname.startsWith('/_next/static/') ||
      url.pathname.startsWith('/_next/image') ||
      url.pathname.startsWith('/images/') ||
      url.pathname.startsWith('/fonts/')),
  handler: new NetworkFirst({
    cacheName: 'app-assets',
    networkTimeoutSeconds: 3,
    plugins: [
      new ExpirationPlugin({
        maxEntries: 300,
        maxAgeSeconds: 30 * 24 * 60 * 60,
      }),
      new CacheableResponsePlugin({
        statuses: [200],
      }),
    ],
  }),
};

const quranDataCache = {
  matcher: ({ url }: { url: URL }) =>
    url.origin === self.location.origin &&
    (url.pathname.startsWith('/data/quran/') ||
      url.pathname.startsWith('/data/mushaf/')),
  handler: new CacheFirst({
    cacheName: 'quran-data-v1',
    plugins: [
      new ExpirationPlugin({
        maxEntries: 500,
        maxAgeSeconds: 90 * 24 * 60 * 60,
      }),
      new CacheableResponsePlugin({
        statuses: [200],
      }),
    ],
  }),
};

const pageNavigationCache = {
  matcher: ({ request }: { request: Request }) => request.mode === 'navigate',
  handler: {
    handle: async (options: HandlerCallbackOptions) => {
      const request =
        typeof options.request === 'string'
          ? new Request(options.request)
          : options.request;
      const pagesCache = await caches.open('pages');

      try {
        const response = await fetch(request);
        if (response.ok) {
          await Promise.all([
            pagesCache.put(request, response.clone()),
            pagesCache.put(new URL(request.url).pathname, response.clone()),
          ]);
          return response;
        }
      } catch {
        // Use the cached document when the network is unavailable.
      }

      const requestUrl = new URL(request.url);
      return (
        (await pagesCache.match(request, { ignoreVary: true })) ??
        (await pagesCache.match(requestUrl.pathname, { ignoreVary: true })) ??
        (await pagesCache.match(shellForUrl(requestUrl), {
          ignoreVary: true,
        })) ??
        (requestUrl.pathname !== '/'
          ? await pagesCache.match('/', { ignoreVary: true })
          : null) ??
        Promise.reject(new Error('No cached document available'))
      );
    },
  },
};

/** Connectivity probes must never be served from a cache. */
const connectivityProbe = {
  matcher: ({ url, sameOrigin }: { url: URL; sameOrigin: boolean }) =>
    sameOrigin && url.pathname === '/offline-check',
  handler: new NetworkOnly(),
};

const runtimeCaching = [
  connectivityProbe,
  pageNavigationCache,
  quranAudioCache,
  apiRecitersCache,
  appAssetsCache,
  quranDataCache,
  ...defaultCache,
];

// App shell URLs to pre-cache on install for offline cold-start support.
// Cached into 'pages', the same cache Serwist's defaultCache navigation
// handler (NetworkFirst) checks when offline.
const APP_SHELL_URLS = [
  '/',
  '/offline',
  '/about',
  '/settings',
  '/en',
  '/en/offline',
  '/en/about',
  '/en/settings',
  '/de',
  '/de/offline',
  '/de/about',
  '/de/settings',
];

/** The precached shell to use for a navigation, by reader locale. */
function shellForUrl(url: URL): string {
  const lang = url.searchParams.get('lang');
  if (lang === 'en' || lang === 'de') return `/${lang}`;
  const segment = url.pathname.split('/')[1];
  return segment === 'en' || segment === 'de' ? `/${segment}` : '/';
}

const isAppAssetUrl = (url: URL) =>
  url.origin === self.location.origin &&
  (url.pathname.startsWith('/_next/static/') ||
    url.pathname.startsWith('/_next/image') ||
    url.pathname.startsWith('/images/') ||
    url.pathname.startsWith('/fonts/') ||
    url.pathname === '/favicon.ico');

async function cacheOfflinePageAssets(response: Response) {
  const html = await response.clone().text();
  const assetUrls = new Set<string>(['/favicon.ico']);
  const assetPattern = /(?:src|href)=["']([^"']+)["']/g;

  for (const match of html.matchAll(assetPattern)) {
    try {
      const assetUrl = new URL(match[1], self.location.origin);
      if (isAppAssetUrl(assetUrl)) assetUrls.add(assetUrl.href);
    } catch {
      // Ignore malformed or external HTML references.
    }
  }

  const assetsCache = await caches.open('app-assets');
  await Promise.allSettled(
    [...assetUrls].map(async (assetUrl) => {
      const assetResponse = await fetch(assetUrl, {
        credentials: 'same-origin',
        cache: 'reload',
        signal: AbortSignal.timeout(8_000),
      });
      if (assetResponse.ok) {
        await assetsCache.put(assetUrl, assetResponse);
      }
    })
  );
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const pagesCache = await caches.open('pages');
      await Promise.allSettled(
        APP_SHELL_URLS.map(async (url) => {
          try {
            const response = await fetch(url, {
              credentials: 'same-origin',
              cache: 'reload',
              signal: AbortSignal.timeout(8_000),
            });
            if (!response.ok) return;

            await cacheOfflinePageAssets(response);
            await pagesCache.put(url, response.clone());
            await pagesCache.put(
              new URL(url, self.location.origin).href,
              response
            );
          } catch {
            // Ignore pre-cache fetch error
          }
        })
      );
    })()
  );
});

const serwist = new Serwist({
  precacheEntries: self.__SW_MANIFEST,
  // Wait for the user to accept the update (see PwaUpdater). This avoids
  // swapping the caches while audio is playing or a download is in progress.
  // Deploy previews/branch deploys auto-activate so testers see the latest
  // cache logic immediately. Production keeps the waiting-update prompt.
  skipWaiting: process.env.NEXT_PUBLIC_IS_PREVIEW === 'true',
  clientsClaim: true,
  navigationPreload: false,
  runtimeCaching,
});

serwist.setCatchHandler(async ({ request }) => {
  if (request.destination === 'document') {
    const pagesCache = await caches.open('pages');
    const matchOptions = { ignoreVary: true, ignoreSearch: true };
    const shell = shellForUrl(new URL(request.url));
    const fallback =
      (await pagesCache.match(shell, matchOptions)) ??
      (shell !== '/' ? await pagesCache.match('/', matchOptions) : null) ??
      (await pagesCache.match('/offline', matchOptions));
    if (fallback) return fallback;

    return new Response(
      '<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Open Tarteel</title><style>body{font-family:system-ui,-apple-system,sans-serif;display:flex;flex-direction:column;align-items:center;justify-content:center;min-height:100vh;margin:0;background:#0f172a;color:#f8fafc;text-align:center;padding:1rem}.btn{margin-top:1rem;padding:0.6rem 1.2rem;border-radius:9999px;background:#38bdf8;color:#0f172a;text-decoration:none;font-weight:bold;cursor:pointer;border:none}</style></head><body><h1>Open Tarteel</h1><p>أنت الآن في وضع عدم الاتصال.</p><button class="btn" onclick="location.replace(\'/\')">العودة للرئيسية</button></body></html>',
      {
        headers: { 'Content-Type': 'text/html; charset=utf-8' },
        status: 200,
      }
    );
  }
  return Response.error();
});

// Drop the old, incorrectly keyed catalog caches on activation.
self.addEventListener('activate', (event) => {
  event.waitUntil(
    Promise.all([
      caches.delete('api-reciters'),
      caches.delete('api-reciters-v2'),
      caches.delete(LEGACY_AUDIO_RUNTIME_CACHE),
    ])
  );
});

// PwaUpdater posts this message after the user accepts the update.
self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    void self.skipWaiting();
  }
});

serwist.addEventListeners();
