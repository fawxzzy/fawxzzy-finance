// The wording is Fitness's. These are the exact strings; a change here is a deliberate parity change.
import { describe, expect, it } from 'vitest';
import { INSTALLED_LEAD, INSTALL_SCREEN_LEADS, INSTALL_STEPS_BY_KIND, dockActionFor, stepText } from './copy';
import { INSTALL_SCREEN_KINDS } from './resolveScreenKind';

describe('install copy', () => {
  it('leads', () => {
    expect(INSTALL_SCREEN_LEADS).toEqual({
      'ios-safari': 'Add it to your home screen to use it as an app.',
      'ios-inapp': 'Open this page in Safari to install.',
      prompt: 'Install it for quick access, even offline.',
      manual: 'Add it to your home screen to use it as an app.',
      desktop: 'Install it to use it as an app on this computer.',
      'desktop-safari': 'This browser cannot install apps. Open this page in Chrome or Edge.',
      unsupported: 'Open this page in Safari, Chrome or Edge to install.',
    });
    expect(INSTALLED_LEAD).toBe('Open it from your home screen.');
  });

  it('steps per kind', () => {
    const text = Object.fromEntries(Object.entries(INSTALL_STEPS_BY_KIND).map(([kind, steps]) => [kind, steps?.map(stepText)]));
    expect(text).toEqual({
      'ios-safari': ['Tap Share [share] in Safari.', 'Choose Add to Home Screen [add].', 'Open the app from your home screen.'],
      'ios-inapp': ['Tap [More] then Open in Safari.', 'Tap Share [share], then Add to Home Screen.'],
      manual: ['Tap [Menu] in your browser.', 'Choose Install app.', 'Open the app from your home screen.'],
      desktop: ['Click the install icon at the end of the address bar.', 'Choose Install.', 'Open the app from your desktop or Start menu.'],
      'desktop-safari': ['Copy the link and open it in Chrome or Edge.', 'Click the install icon in the address bar.', 'Open the app from your desktop or Start menu.'],
    });
  });

  it('computer kinds carry no phone words', () => {
    for (const kind of ['desktop', 'desktop-safari'] as const) {
      const all = (INSTALL_STEPS_BY_KIND[kind] ?? []).map(stepText).join(' ') + INSTALL_SCREEN_LEADS[kind];
      expect(all).not.toMatch(/home screen|tap|phone/i);
    }
  });

  it('dock rules: copy where the user must switch browser, install where the prompt is ready, otherwise none', () => {
    const rules = Object.fromEntries(INSTALL_SCREEN_KINDS.map((kind) => [kind, dockActionFor(kind)]));
    expect(rules).toEqual({
      installed: null,
      'ios-inapp': 'copy',
      'ios-safari': null,
      unsupported: null,
      prompt: 'install',
      desktop: null,
      'desktop-safari': 'copy',
      manual: null,
    });
  });
});
