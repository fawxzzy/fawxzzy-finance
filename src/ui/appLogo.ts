// The ONE in-app logo source: the loading state (BootScreen), the boot recovery screen and the install screen.
// icon-192 (2x) and icon-288 (3x, scripts/brand.mjs APP_LOGO_SIZE) are both precached (vite.config.ts), so a logo of up
// to 96 css px is never upscaled on a dpr 3 phone and still shows offline (failure 18). Every image URL the shell names
// must be precached: scripts/sw-offline.test.ts checks the built sw.js against scripts/shell-images.mjs.
export const APP_LOGO_SRC = '/icon-192.png';
export const APP_LOGO_SRCSET = '/icon-192.png 2x, /icon-288.png 3x';
