// A stopped sign-in comes back to Finance with a notice: port of Mazer's return notice (mazer origin/main
// src/legacy-runtime/legacyAuthReturnNotice.ts), same key, same closed set, same scrub.
//
// When the account host cannot finish an authorization (the request expired, was invalid, or belongs to another
// signed-in account) it sends the person to the constant `https://finance.fawxzzy.com/?notice=expired`; when the
// account service or the approval call failed it sends `?notice=unavailable` (FawxzzyWeb `oauthSignInNoticeUrl`,
// src/lib/auth/mazer-oauth.ts, for the registered `finance` app in src/lib/auth/oauth-apps.mjs). The key is never an
// OAuth callback: it carries no code, state or error, and nothing in it is followed. Finance reads it once at boot,
// before the account client runs, stays in the app (a stopped sign-in must not leave again: in the installed app a
// second redirect while the account service is down would loop, and a standalone window has no back button), shows
// the matching SIGN_IN_PROBLEM line with a Sign in action, and strips the key from the address bar.
//
// Unknown values (and a repeated key) are ignored: no line is shown. The key is still stripped so a reload or a
// shared link never replays it. Pure apart from the injected location/history; the browser binding is
// src/shell/bootstrap.tsx (readLaunchContext).
import type { AccountAuthErrorCategory } from '@fawxzzy/app-kit/auth';

export const RETURN_NOTICE_PARAM = 'notice';

export type ReturnNotice = 'expired' | 'unavailable';

const RETURN_NOTICES: ReadonlySet<string> = new Set<ReturnNotice>(['expired', 'unavailable']);

/**
 * The SIGN_IN_PROBLEM line each notice shows (src/account/boot.ts). `expired` covers every "start again from the app"
 * case the host sends (expired, invalid or other-account request), so it reads as the generic "could not finish" line,
 * as in Mazer (its callback line); `pending_expired` would be wrong for the other-account case. `unavailable` is the
 * outage line.
 */
export const RETURN_NOTICE_CATEGORY: Readonly<Record<ReturnNotice, AccountAuthErrorCategory>> = Object.freeze({
  expired: 'callback_malformed',
  unavailable: 'authorization_unavailable',
});

/** Exactly one `notice` value from the closed set, else null. */
export function parseReturnNotice(search: string): ReturnNotice | null {
  const values = new URLSearchParams(search).getAll(RETURN_NOTICE_PARAM);
  if (values.length !== 1) return null;
  const [value] = values;
  return value !== undefined && RETURN_NOTICES.has(value) ? (value as ReturnNotice) : null;
}

export interface ReturnNoticeLocation {
  hash: string;
  pathname: string;
  search: string;
}

export interface ReturnNoticeHistory {
  replaceState(data: unknown, unused: string, url?: string | URL | null): void;
}

/**
 * Reads the notice and strips every `notice` key from the address bar (other query keys and the hash stay). With
 * `ignore` set (a sign-in return is on the same URL, and its outcome is the more specific story) the key is stripped
 * but no notice is returned. No `notice` key: the address bar is not touched.
 */
export function captureAndScrubReturnNotice(location: ReturnNoticeLocation, history: ReturnNoticeHistory, options: { ignore?: boolean } = {}): ReturnNotice | null {
  const query = new URLSearchParams(location.search);
  if (!query.has(RETURN_NOTICE_PARAM)) return null;
  const notice = parseReturnNotice(location.search);
  query.delete(RETURN_NOTICE_PARAM);
  const search = query.toString();
  history.replaceState(null, '', `${location.pathname}${search ? `?${search}` : ''}${location.hash}`);
  return options.ignore === true ? null : notice;
}
