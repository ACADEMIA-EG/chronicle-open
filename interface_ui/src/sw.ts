/// <reference lib="webworker" />
/** Chronicle's service worker: opens offline, and keeps the last data it saw for when the network is gone. */
import { clientsClaim } from 'workbox-core'
import { ExpirationPlugin } from 'workbox-expiration'
import { cleanupOutdatedCaches, createHandlerBoundToURL, precacheAndRoute } from 'workbox-precaching'
import { NavigationRoute, registerRoute } from 'workbox-routing'
import { NetworkFirst } from 'workbox-strategies'

declare const self: ServiceWorkerGlobalScope & { __WB_MANIFEST: Array<{ url: string; revision: string | null }> }

cleanupOutdatedCaches()
precacheAndRoute(self.__WB_MANIFEST)
clientsClaim()

registerRoute(new NavigationRoute(createHandlerBoundToURL('/index.html'), { denylist: [/^\/api\//, /\.html$/] }))
registerRoute(
  ({ url, request }) => request.method === 'GET' && url.origin === self.location.origin && /^\/api\/(health|nodes|checkpoints|telemetry|hazards|epoch|sdr\/passes)/.test(url.pathname),
  new NetworkFirst({ cacheName: 'api-snapshots', networkTimeoutSeconds: 4, plugins: [new ExpirationPlugin({ maxEntries: 40, maxAgeSeconds: 24 * 3600 })] }),
)

self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') void self.skipWaiting()
})
