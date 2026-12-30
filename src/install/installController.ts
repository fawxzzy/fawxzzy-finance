// The one install controller for the page. All install state (platform, standalone, installed, the captured
// beforeinstallprompt, the iOS in-app flag) comes from @fawxzzy/app-kit's createInstallController; there is no second
// copy of platform detection or prompt capture in Finance. It is created at startup (main.tsx) so a
// beforeinstallprompt that fires before React mounts is not missed.
import { useSyncExternalStore } from 'react';
import { createInstallController, type InstallController, type InstallState } from '@fawxzzy/app-kit/install';

let shared: InstallController | null = null;

export function getInstallController(): InstallController {
  shared ??= createInstallController();
  return shared;
}

export function useInstallState(controller: InstallController): InstallState {
  return useSyncExternalStore(
    (listener) => controller.subscribe(listener),
    () => controller.getState(),
    () => controller.getState(),
  );
}
