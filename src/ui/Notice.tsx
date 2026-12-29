import type { Notice as NoticeData } from '../shell/store';

/** An in-flow message. Never red text: tone is carried by an icon word, a border and the text itself. */
export function Notice({ notice, onDismiss }: { notice: NoticeData; onDismiss?: () => void }) {
  return (
    <div className={`notice notice-${notice.tone}`} role="status" aria-live="polite">
      <p className="notice-text">{notice.text}</p>
      <div className="notice-actions">
        {notice.action ? (
          <button type="button" className="btn btn-quiet" onClick={notice.action.run}>
            {notice.action.label}
          </button>
        ) : null}
        {onDismiss ? (
          <button type="button" className="btn btn-quiet" onClick={onDismiss}>
            Dismiss
          </button>
        ) : null}
      </div>
    </div>
  );
}

/** Same look, for messages that live inside a form or sheet instead of the app notice slot. */
export function InlineNotice({ tone = 'warning', children }: { tone?: 'info' | 'warning'; children: string }) {
  return (
    <div className={`notice notice-${tone}`} role="status" aria-live="polite">
      <p className="notice-text">{children}</p>
    </div>
  );
}
