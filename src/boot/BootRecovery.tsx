import '../styles/boot.css';
import '../styles/boot-recovery.css';
import { APP_LOGO_SRC, APP_LOGO_SRCSET } from '../ui/appLogo';

export type BootRecoveryReason = 'slow' | 'failed';

export const BOOT_RECOVERY_COPY: Record<BootRecoveryReason, { title: string; text: string }> = {
  slow: { title: 'Finance is taking too long to open', text: 'Check your connection and try again, or open the app on this device without your account for now.' },
  failed: { title: 'Finance could not open', text: 'Try again, or open the app on this device without your account for now.' },
};

/**
 * What the page shows when the start-up hung or failed (src/boot/start.ts), so the root is never left empty behind a
 * dismissed splash. Same logo and canvas as the loading state; two 44px actions.
 */
export function BootRecovery({ reason, onRetry, onContinue }: { reason: BootRecoveryReason; onRetry(): void; onContinue(): void }) {
  const copy = BOOT_RECOVERY_COPY[reason];
  return (
    <main className="boot-screen boot-screen--screen boot-recovery" role="alert" aria-labelledby="boot-recovery-title">
      <div className="boot-screen-mark">
        <img className="boot-screen-logo" src={APP_LOGO_SRC} srcSet={APP_LOGO_SRCSET} alt="" width={192} height={192} decoding="async" />
      </div>
      <h1 id="boot-recovery-title" className="boot-recovery-title">
        {copy.title}
      </h1>
      <p className="boot-recovery-text">{copy.text}</p>
      <div className="boot-recovery-actions">
        <button type="button" className="btn btn-primary" onClick={onRetry}>
          Try again
        </button>
        <button type="button" className="btn btn-quiet" onClick={onContinue}>
          Continue without an account
        </button>
      </div>
    </main>
  );
}
