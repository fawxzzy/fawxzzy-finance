// Which install screen a browser gets. This is Fitness's `resolveInstallScreenKind` (Fitness
// src/components/install/InstallRouteSurface.tsx), same precedence, same kinds; the parity table in
// resolveScreenKind.test.ts holds it to Fitness's own cases. No screen offers a way into the app before it runs installed.
import type { InstallContext } from './context';

export type InstallScreenKind =
  | 'ios-safari'
  | 'ios-inapp'
  | 'prompt'
  | 'manual'
  | 'desktop'
  | 'desktop-safari'
  | 'unsupported'
  | 'installed';

export const INSTALL_SCREEN_KINDS: readonly InstallScreenKind[] = [
  'installed',
  'ios-inapp',
  'ios-safari',
  'unsupported',
  'prompt',
  'desktop',
  'desktop-safari',
  'manual',
];

export type ResolverContext = Pick<
  InstallContext,
  | 'platform'
  | 'browserKind'
  | 'hasSupportedInstallPath'
  | 'shouldShowIOSOpenInSafariGate'
  | 'shouldShowIOSAddToHomeScreenGate'
  | 'canUseNativeInstallPrompt'
>;

export function resolveInstallScreenKind(
  context: ResolverContext,
  { isInstalled = false }: { isInstalled?: boolean } = {},
): InstallScreenKind {
  if (isInstalled) return 'installed';
  if (context.shouldShowIOSOpenInSafariGate) return 'ios-inapp';
  if (context.shouldShowIOSAddToHomeScreenGate) return 'ios-safari';
  if (!context.hasSupportedInstallPath) return 'unsupported';
  if (context.canUseNativeInstallPrompt) return 'prompt';
  if (context.platform === 'desktop') return context.browserKind === 'safari' ? 'desktop-safari' : 'desktop';
  return 'manual';
}
