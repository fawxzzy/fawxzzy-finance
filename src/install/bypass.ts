// Who may skip the install gate: Claude and testers on a dev server or a test-mode build, never a real user.
// Production builds pass neither flag, so there the gate has no exemption at all (Fitness's policy; Mazer also exempts
// localhost and Finance does not, so a stray local origin cannot unlock a production bundle).
import { testModeAllowed } from '../testmode/gate';
import { INSTALL_BYPASS_QUERY_PARAM } from './config';
import { isAuthCallback } from './gatePolicy';

export interface BypassRequest {
  /** `import.meta.env.DEV` */
  dev: boolean;
  /** `import.meta.env.VITE_TEST_MODE` */
  buildFlag: string | undefined;
  /** `location.search` at boot */
  search: string;
}

/**
 * The load that carries a sign-in return (`/?code&state`): the boot exchanges the code and scrubs the URL before the
 * first render, so the gate would otherwise see a plain app path and send a signed-in user to /install. That one page
 * load passes (decided from the first URL, once); the next load is gated as usual. Also allowed in production: it
 * grants nothing but an unredirected first paint of the session the user just earned.
 */
export function installGateExemptAtBoot(request: BypassRequest): boolean {
  return installGateExempt(request) || isAuthCallback(request.search);
}

export function installGateExempt({ dev, buildFlag, search }: BypassRequest): boolean {
  if (testModeAllowed({ dev, buildFlag, search })) return true;
  const buildAllows = dev || buildFlag === '1';
  return buildAllows && new URLSearchParams(search).get(INSTALL_BYPASS_QUERY_PARAM) === '1';
}
