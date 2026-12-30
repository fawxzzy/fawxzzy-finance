// Wraps the app in main.tsx (outside <App>, so App and its tests are unchanged). Decides per render, from the pure
// policy: show /install, pass the app through, or replace the URL with /install?returnTo=<path+search>.
import { useEffect, type ReactNode } from 'react';
import type { InstallController } from '@fawxzzy/app-kit/install';
import { BootScreen } from '../ui/BootScreen';
import { replace, usePath } from '../shell/router';
import { decideGate } from './gatePolicy';
import { InstallRoute } from './InstallRoute';
import { useInstallState } from './installController';

export function InstallGate({ controller, exempt, children }: { controller: InstallController; exempt: boolean; children: ReactNode }) {
  const path = usePath();
  const state = useInstallState(controller);
  const search = window.location.search;
  const decision = decideGate({ path, search, standalone: state.standalone, exempt });

  const redirectTo = decision.kind === 'redirect' ? decision.to : null;
  useEffect(() => {
    if (redirectTo) replace(redirectTo);
  }, [redirectTo]);

  if (decision.kind === 'install') return <InstallRoute controller={controller} />;
  if (decision.kind === 'redirect') return <BootScreen />;
  return <>{children}</>;
}
