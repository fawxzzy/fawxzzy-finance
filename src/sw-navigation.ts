// Which page navigations the service worker answers with the precached app shell (index.html).
// Pure and dependency-free so vitest covers it; src/sw.ts wires it into a workbox NavigationRoute.
//
// Every app route ("/bills", "/spending", ...) is the same index.html on the server (vercel.json rewrite), so offline
// every navigation that is not a real file must get the cached shell. File-like URLs and the version probe must
// NEVER get the shell: a missing file has to fail honestly, and /app-version.json has to reach the network.

/** The precache key of the app shell (the `url` of the index.html entry in the injected manifest). */
export const APP_SHELL_URL = 'index.html';

/** Matched against `pathname + search` by workbox, so each pattern must also hold with a query string. */
export const NAVIGATION_DENYLIST: readonly RegExp[] = [
  /^\/app-version\.json(?:[?#].*)?$/, // the update probe: always the network
  /^\/api(?:[/?#]|$)/, // server functions, never a page
  /^[^?#]*\/[^/?#]+\.[^/?#]*(?:[?#].*)?$/, // anything file-like: sw.js, manifest, icons, assets/*.js
];

/** True when a same-origin navigation to this path (with optional query) should be answered with the app shell. */
export function isAppShellNavigation(pathAndSearch: string): boolean {
  return !NAVIGATION_DENYLIST.some((pattern) => pattern.test(pathAndSearch));
}
