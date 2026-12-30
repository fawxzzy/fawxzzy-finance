// Who may skip the install gate: Claude and testers on a dev server or a test-mode build, never a real user.
// Production builds pass neither flag, so there the gate has no exemption at all (Fitness's policy; Mazer also exempts
// localhost and Finance does not, so a stray local origin cannot unlock a production bundle).
import { testModeAllowed } from '../testmode/gate';
import { INSTALL_BYPASS_QUERY_PARAM } from './config';

export interface BypassRequest {
  /** `import.meta.env.DEV` */
  dev: boolean;
  /** `import.meta.env.VITE_TEST_MODE` */
  buildFlag: string | undefined;
  /** `location.search` at boot */
  search: string;
}

export function installGateExempt({ dev, buildFlag, search }: BypassRequest): boolean {
  if (testModeAllowed({ dev, buildFlag, search })) return true;
  const buildAllows = dev || buildFlag === '1';
  return buildAllows && new URLSearchParams(search).get(INSTALL_BYPASS_QUERY_PARAM) === '1';
}
