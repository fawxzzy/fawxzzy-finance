/// <reference lib="webworker" />
import { cleanupOutdatedCaches, createHandlerBoundToURL, precacheAndRoute } from 'workbox-precaching';
import { NavigationRoute, registerRoute } from 'workbox-routing';
import { APP_SHELL_URL, NAVIGATION_DENYLIST } from './sw-navigation';

declare const self: ServiceWorkerGlobalScope & {
  __WB_MANIFEST: Array<string | { url: string; revision: string | null }>;
};

interface PushPayload {
  title?: string;
  body?: string;
  url?: string;
}

precacheAndRoute(self.__WB_MANIFEST);
cleanupOutdatedCaches();

// Every app route is the same page: answer any page navigation that is not a real file with the precached shell,
// so a hard navigation to /bills works offline, not only "/". The denylist keeps files and the version probe on the network.
registerRoute(new NavigationRoute(createHandlerBoundToURL(APP_SHELL_URL), { denylist: [...NAVIGATION_DENYLIST] }));

self.addEventListener('push', (event) => {
  let payload: PushPayload = {};
  try {
    payload = event.data ? (event.data.json() as PushPayload) : {};
  } catch {
    payload = { body: event.data?.text() };
  }
  event.waitUntil(
    self.registration.showNotification(payload.title ?? 'Fawxzzy Finance', {
      body: payload.body,
      icon: '/icon-192.png',
      data: { url: payload.url ?? '/' },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const data = event.notification.data as { url?: string } | undefined;
  const url = data?.url ?? '/';
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      const target = new URL(url, self.location.origin).href;
      const existing = windows.find((w) => w.url === target);
      if (existing) return void (await existing.focus());
      await self.clients.openWindow(target);
    })(),
  );
});
