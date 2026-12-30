// The account host's stopped-sign-in notice (port of Mazer legacyAuthReturnNotice): closed set, read once, stripped.
import { describe, expect, it, vi } from 'vitest';
import { SIGN_IN_PROBLEM } from './boot';
import { RETURN_NOTICE_CATEGORY, RETURN_NOTICE_PARAM, captureAndScrubReturnNotice, parseReturnNotice } from './returnNotice';

const at = (search: string, pathname = '/', hash = '') => ({ pathname, search, hash });

describe('parseReturnNotice', () => {
  it('reads exactly one value from the closed set', () => {
    expect(RETURN_NOTICE_PARAM).toBe('notice');
    expect(parseReturnNotice('?notice=expired')).toBe('expired');
    expect(parseReturnNotice('?notice=unavailable')).toBe('unavailable');
  });

  it('ignores unknown values, a repeated key and no key', () => {
    expect(parseReturnNotice('?notice=bogus')).toBeNull();
    expect(parseReturnNotice('?notice=expired&notice=expired')).toBeNull();
    expect(parseReturnNotice('')).toBeNull();
    expect(parseReturnNotice('?code=x&state=y')).toBeNull();
  });

  it('every notice maps to a SIGN_IN_PROBLEM line', () => {
    for (const category of Object.values(RETURN_NOTICE_CATEGORY)) expect(SIGN_IN_PROBLEM[category]).toBeTruthy();
  });
});

describe('captureAndScrubReturnNotice', () => {
  it('returns the notice and strips only the notice key (other keys and the hash stay)', () => {
    const history = { replaceState: vi.fn() };
    expect(captureAndScrubReturnNotice(at('?notice=expired&tab=1', '/bills', '#x'), history)).toBe('expired');
    expect(history.replaceState).toHaveBeenCalledWith(null, '', '/bills?tab=1#x');
  });

  it('an unknown value is still stripped, so a reload never replays it', () => {
    const history = { replaceState: vi.fn() };
    expect(captureAndScrubReturnNotice(at('?notice=bogus'), history)).toBeNull();
    expect(history.replaceState).toHaveBeenCalledWith(null, '', '/');
  });

  it('with ignore (a sign-in return on the same URL) the key is stripped but no notice is returned', () => {
    const history = { replaceState: vi.fn() };
    expect(captureAndScrubReturnNotice(at('?code=c&state=s&notice=expired'), history, { ignore: true })).toBeNull();
    expect(history.replaceState).toHaveBeenCalledWith(null, '', '/?code=c&state=s');
  });

  it('no notice key: the address bar is not touched', () => {
    const history = { replaceState: vi.fn() };
    expect(captureAndScrubReturnNotice(at('?tab=1'), history)).toBeNull();
    expect(history.replaceState).not.toHaveBeenCalled();
  });
});
