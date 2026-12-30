// /install: reads the kit controller, builds the context, resolves the screen kind, renders it. Standalone goes
// straight on to the saved destination (never shows an install screen inside the installed app).
import { useEffect, useMemo, useState } from 'react';
import type { InstallController } from '@fawxzzy/app-kit/install';
import { BootScreen } from '../ui/BootScreen';
import { replace } from '../shell/router';
import {
  FINANCE_INSTALL_CONFIG,
  INSTALL_CONTEXT_QUERY_PARAM,
  RETURN_TO_QUERY_PARAM,
  getCanonicalInstallUrl,
  getInstalledAppHref,
  type InstallConfig,
} from './config';
import { buildInstallContext } from './context';
import { InstallScreen, type InstallCopyState } from './InstallScreen';
import { resolveInstallScreenKind } from './resolveScreenKind';
import { useInstallState } from './installController';

export async function copyText(text: string): Promise<void> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text);
    return;
  }
  const input = document.createElement('textarea');
  input.value = text;
  input.setAttribute('readonly', '');
  input.style.position = 'absolute';
  input.style.left = '-9999px';
  document.body.appendChild(input);
  input.select();
  const ok = document.execCommand('copy');
  document.body.removeChild(input);
  if (!ok) throw new Error('Copy is unavailable.');
}

export function InstallRoute({
  controller,
  config = FINANCE_INSTALL_CONFIG,
  search = window.location.search,
  userAgent = navigator.userAgent,
}: {
  controller: InstallController;
  config?: InstallConfig;
  search?: string;
  userAgent?: string;
}) {
  const state = useInstallState(controller);
  const params = useMemo(() => new URLSearchParams(search), [search]);
  const returnTo = params.get(RETURN_TO_QUERY_PARAM);
  const override = params.get(INSTALL_CONTEXT_QUERY_PARAM);
  const [copyState, setCopyState] = useState<InstallCopyState>('idle');
  const [isPrompting, setIsPrompting] = useState(false);

  const context = useMemo(
    () => buildInstallContext({ state, userAgent, override, allowOverride: true }),
    [state, userAgent, override],
  );

  useEffect(() => {
    if (context.isStandalone) replace(getInstalledAppHref(returnTo));
  }, [context.isStandalone, returnTo]);

  useEffect(() => {
    if (copyState !== 'copied') return;
    const timer = window.setTimeout(() => setCopyState('idle'), 2400);
    return () => window.clearTimeout(timer);
  }, [copyState]);

  if (context.isStandalone) return <BootScreen />;

  const kind = resolveInstallScreenKind(context, { isInstalled: state.installed });

  return (
    <InstallScreen
      kind={kind}
      config={config}
      copyState={copyState}
      isPrompting={isPrompting}
      onInstall={() => {
        setIsPrompting(true);
        void controller.prompt().finally(() => setIsPrompting(false));
      }}
      onCopy={() => {
        copyText(getCanonicalInstallUrl(config)).then(
          () => setCopyState('copied'),
          () => setCopyState('error'),
        );
      }}
    />
  );
}
