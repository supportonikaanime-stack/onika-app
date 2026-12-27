const PREFIX = 'onika-player-static-';
const CACHE = PREFIX + 'pwa-shell-1';
const SCOPE = self.registration.scope;
const WORKER = new URL('player-preview-worker.js', SCOPE).href;
const INDEX = new URL('index.html', SCOPE).href;
const APP_SCRIPT = new URL('app.js', SCOPE).href;
const STATIC_FILE = /\\.(?:html|js|css|svg|png|webp|ico|webmanifest|woff2?)$/i;

self.addEventListener('install', event => event.waitUntil((async () => {
    await self.skipWaiting();
    const cache = await caches.open(CACHE);
    await Promise.all([INDEX, APP_SCRIPT].map(async url => {
        try {
            const response = await fetch(url, { cache: 'reload' });
            if (response.ok && response.status === 200) await cache.put(url, response.clone());
        } catch {}
    }));
})()));

self.addEventListener('activate', event => event.waitUntil((async () => {
    try {
        const keys = await caches.keys();
        await Promise.all(keys.filter(key => key.startsWith(PREFIX) && key !== CACHE).map(key => caches.delete(key)));
    } finally {
        await self.clients.claim();
    }
})()));

function isAppShellRequest(request) {
    if (request.method !== 'GET' || request.headers.has('Range')) return false;
    const url = new URL(request.url);
    const scope = new URL(SCOPE);
    if (url.origin !== scope.origin || !url.pathname.startsWith(scope.pathname)) return false;
    if (/\/(?:api|auth|rest|functions)\//i.test(url.pathname)) return false;
    if (/\.(?:m3u8|mpd|m4s|ts|mp4|m4v|webm|aac|mp3|mov)$/i.test(url.pathname)) return false;
    if (request.destination === 'video' || request.destination === 'audio') return false;
    return request.mode === 'navigate' ||
        ['script', 'style', 'font'].includes(request.destination) ||
        STATIC_FILE.test(url.pathname);
}

async function networkFirstStatic(request) {
    const cache = await caches.open(CACHE);
    try {
        const response = await fetch(request);
        if (response.ok && response.status === 200 && response.type !== 'opaque') {
            await cache.put(request, response.clone()).catch(() => {});
            if (request.mode === 'navigate') await cache.put(INDEX, response.clone()).catch(() => {});
        } else if (response.status >= 500) {
            const cached = await cache.match(request);
            if (cached) return cached;
            if (request.mode === 'navigate') {
                const fallback = await cache.match(INDEX);
                if (fallback) return fallback;
            }
        }
        return response;
    } catch (error) {
        const cached = await cache.match(request);
        if (cached) return cached;
        if (request.mode === 'navigate') {
            const fallback = await cache.match(INDEX);
            if (fallback) return fallback;
            return new Response('OnikaAnime: для первого открытия приложения требуется подключение к интернету.', {
                status: 503,
                headers: { 'content-type': 'text/plain; charset=utf-8' }
            });
        }
        throw error;
    }
}

self.addEventListener('fetch', event => {
    const request = event.request;
    if (request.method !== 'GET' || request.headers.has('Range')) return;

    // Keep the existing preview-worker cache behavior.
    if (request.url === WORKER) {
        event.respondWith((async () => {
            const cache = await caches.open(CACHE).catch(() => null);
            try {
                const response = await fetch(request);
                if (response.ok && cache) await cache.put(request, response.clone()).catch(() => {});
                return response;
            } catch (error) {
                const cached = cache && await cache.match(request);
                if (cached) return cached;
                throw error;
            }
        })());
        return;
    }

    // Cache only the static app shell. API data, auth and video streams stay online-only.
    if (isAppShellRequest(request)) event.respondWith(networkFirstStatic(request));
});
