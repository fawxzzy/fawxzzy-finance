// Install screen copy. The words are Fitness's (src/components/install/InstallGateChrome.tsx), the Mazer-shared
// computer steps included; the only app-specific word is the name, which comes from the config. Steps are lists of
// text and icon tokens so the renderer stays a thin map, and so tests can compare the wording without rendering.
import type { InstallScreenKind } from './resolveScreenKind';

export type StepIcon = { icon: 'share' } | { icon: 'add' } | { icon: 'dots'; label: 'More' | 'Menu' };
export type StepPart = string | StepIcon;
export type InstallStep = readonly StepPart[];

export const INSTALL_SCREEN_LEADS: Record<Exclude<InstallScreenKind, 'installed'>, string> = {
  'ios-safari': 'Add it to your home screen to use it as an app.',
  'ios-inapp': 'Open this page in Safari to install.',
  prompt: 'Install it for quick access, even offline.',
  manual: 'Add it to your home screen to use it as an app.',
  desktop: 'Install it to use it as an app on this computer.',
  'desktop-safari': 'This browser cannot install apps. Open this page in Chrome or Edge.',
  unsupported: 'Open this page in Safari, Chrome or Edge to install.',
};

export const INSTALLED_LEAD = 'Open it from your home screen.';

const IOS_SAFARI_STEPS: readonly InstallStep[] = [
  ['Tap Share ', { icon: 'share' }, ' in Safari.'],
  ['Choose Add to Home Screen ', { icon: 'add' }, '.'],
  ['Open the app from your home screen.'],
];

const IOS_IN_APP_STEPS: readonly InstallStep[] = [
  ['Tap ', { icon: 'dots', label: 'More' }, ' then Open in Safari.'],
  ['Tap Share ', { icon: 'share' }, ', then Add to Home Screen.'],
];

const MANUAL_STEPS: readonly InstallStep[] = [
  ['Tap ', { icon: 'dots', label: 'Menu' }, ' in your browser.'],
  ['Choose Install app.'],
  ['Open the app from your home screen.'],
];

// Computer steps: no phone words, no home screen.
const DESKTOP_STEPS: readonly InstallStep[] = [
  ['Click the install icon at the end of the address bar.'],
  ['Choose Install.'],
  ['Open the app from your desktop or Start menu.'],
];

const DESKTOP_SAFARI_STEPS: readonly InstallStep[] = [
  ['Copy the link and open it in Chrome or Edge.'],
  ['Click the install icon in the address bar.'],
  ['Open the app from your desktop or Start menu.'],
];

export const INSTALL_STEPS_BY_KIND: Partial<Record<InstallScreenKind, readonly InstallStep[]>> = {
  'ios-safari': IOS_SAFARI_STEPS,
  'ios-inapp': IOS_IN_APP_STEPS,
  manual: MANUAL_STEPS,
  desktop: DESKTOP_STEPS,
  'desktop-safari': DESKTOP_SAFARI_STEPS,
};

/** The dock button, per kind: Copy link where the user must switch browser, Install where the prompt is ready. */
export function dockActionFor(kind: InstallScreenKind): 'copy' | 'install' | null {
  if (kind === 'ios-inapp' || kind === 'desktop-safari') return 'copy';
  if (kind === 'prompt') return 'install';
  return null;
}

/** Plain-text form of a step, for tests and aria labels. */
export function stepText(step: InstallStep): string {
  return step.map((part) => (typeof part === 'string' ? part : part.icon === 'dots' ? `[${part.label}]` : `[${part.icon}]`)).join('');
}
