// The install screen renderer: Auth Surface family anatomy (app icon, product-name kicker, title, lead, steps, one
// legal row, ONE full-width dock button, no error on the dock). It decides nothing: the kind comes from
// resolveInstallScreenKind, the words from copy.ts, and every Finance-specific value from the config.
import type { CSSProperties, ReactNode } from 'react';
import { FINANCE_INSTALL_CONFIG, type InstallConfig } from './config';
import { INSTALLED_LEAD, INSTALL_SCREEN_LEADS, INSTALL_STEPS_BY_KIND, dockActionFor, type StepPart } from './copy';
import type { InstallScreenKind } from './resolveScreenKind';

export type InstallCopyState = 'idle' | 'copied' | 'error';

const ICON_PROPS = {
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.8,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
} as const;

function StepIcon({ part }: { part: Exclude<StepPart, string> }) {
  if (part.icon === 'share') {
    return (
      <svg {...ICON_PROPS} role="img" aria-label="Share">
        <path d="M12 15V3.5M8 7l4-4 4 4M6 11H5.5A1.5 1.5 0 004 12.5v7A1.5 1.5 0 005.5 21h13a1.5 1.5 0 001.5-1.5v-7a1.5 1.5 0 00-1.5-1.5H18" />
      </svg>
    );
  }
  if (part.icon === 'add') {
    return (
      <svg {...ICON_PROPS} aria-hidden="true">
        <rect x="4" y="4" width="16" height="16" rx="4" />
        <path d="M12 8.5v7M8.5 12h7" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" role="img" aria-label={part.label}>
      <circle cx="5.5" cy="12" r="1.8" />
      <circle cx="12" cy="12" r="1.8" />
      <circle cx="18.5" cy="12" r="1.8" />
    </svg>
  );
}

function themeStyle(config: InstallConfig): CSSProperties {
  const { theme } = config;
  return {
    '--fx-base': theme.base,
    '--fx-ac': theme.accent,
    '--fx-primary': theme.accent,
    '--fx-text': theme.text,
    '--fx-on-primary': theme.onAccent,
  } as CSSProperties;
}

function Shell({ config, variant, testId, kind, children }: { config: InstallConfig; variant: 'install' | 'status'; testId: string; kind: InstallScreenKind; children: ReactNode }) {
  return (
    <main
      className="fx-auth"
      style={themeStyle(config)}
      data-auth-family="fawxzzy"
      data-auth-layout="surface-v2"
      data-auth-product="finance"
      data-auth-variant={variant}
      data-install-kind={kind}
      data-testid={testId}
    >
      <div className="fx-auth__frame" data-testid="auth-shell-content">
        {children}
      </div>
    </main>
  );
}

function AppIcon({ config, placement }: { config: InstallConfig; placement: 'top' | 'mark' }) {
  return (
    <img
      className={placement === 'top' ? 'fx-appicon fx-appicon--top' : 'fx-appicon'}
      src={config.logoPath}
      srcSet={config.logoSrcSet}
      alt=""
      width={placement === 'top' ? 60 : 76}
      height={placement === 'top' ? 60 : 76}
      decoding="sync"
      data-testid="auth-app-icon"
    />
  );
}

function DockSpinner() {
  return (
    <svg className="fx-auth-dock__sp" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
      <circle cx="12" cy="12" r="9" opacity=".25" />
      <path d="M12 3a9 9 0 019 9" />
    </svg>
  );
}

export interface InstallScreenProps {
  kind: InstallScreenKind;
  config?: InstallConfig;
  copyState?: InstallCopyState;
  onCopy?: () => void;
  onInstall?: () => void;
  isPrompting?: boolean;
}

export function InstallScreen({ kind, config = FINANCE_INSTALL_CONFIG, copyState = 'idle', onCopy, onInstall, isPrompting = false }: InstallScreenProps) {
  if (kind === 'installed') {
    return (
      <Shell config={config} variant="status" testId="install-installed" kind={kind}>
        <p className="fx-kick">{config.kicker}</p>
        <div className="fx-stat">
          <div className="fx-mark">
            <AppIcon config={config} placement="mark" />
          </div>
          <h1 className="fx-ttl">{`${config.appName} is installed`}</h1>
          <p className="fx-lead">{INSTALLED_LEAD}</p>
        </div>
      </Shell>
    );
  }

  const steps = INSTALL_STEPS_BY_KIND[kind];
  const title = `Install ${config.appName}`;
  const dock = dockActionFor(kind);

  return (
    <Shell config={config} variant="install" testId="install-shell" kind={kind}>
      <header className="fx-head" data-testid="auth-intro">
        <AppIcon config={config} placement="top" />
        <p className="fx-kick">{config.kicker}</p>
        <h1 className="fx-ttl">{title}</h1>
        <p className="fx-lead">{INSTALL_SCREEN_LEADS[kind]}</p>
      </header>
      <section className="fx-body fx-body--top" aria-label={title} data-install-kind={kind} data-testid="auth-card">
        {steps ? (
          <ol className="fx-steps" aria-label={title} data-testid="install-steps">
            {steps.map((step, index) => (
              <li key={index}>
                <span className="fx-steps__n" aria-hidden="true">{index + 1}</span>
                <span>
                  {step.map((part, partIndex) => (typeof part === 'string' ? part : <StepIcon key={partIndex} part={part} />))}
                </span>
              </li>
            ))}
          </ol>
        ) : null}
      </section>
      <nav className="fx-legal" aria-label="Legal" data-testid="auth-legal-row">
        <a className="fx-link" href={config.legalLinks.privacy} target="_blank" rel="noopener noreferrer">Privacy</a>
        <a className="fx-link" href={config.legalLinks.terms} target="_blank" rel="noopener noreferrer">Terms</a>
      </nav>
      {dock === 'copy' ? (
        <button type="button" className="fx-auth-dock" onClick={onCopy} data-auth-primary-action="true" data-testid="auth-dock">
          {copyState === 'copied' ? 'Link copied' : 'Copy link'}
        </button>
      ) : null}
      {dock === 'install' ? (
        <button
          type="button"
          className="fx-auth-dock"
          onClick={onInstall}
          disabled={isPrompting}
          aria-busy={isPrompting || undefined}
          data-busy={isPrompting ? 'true' : undefined}
          data-auth-primary-action="true"
          data-testid="auth-dock"
        >
          {isPrompting ? <DockSpinner /> : null}
          Install
        </button>
      ) : null}
    </Shell>
  );
}
