import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { BILL_ICONS } from '../domain';
import { BillBadge, BillIcon } from './BillIcon';

afterEach(cleanup);

describe('BillIcon', () => {
  it('draws an svg for every icon in the set, hidden from screen readers', () => {
    for (const icon of BILL_ICONS) {
      const { container, unmount } = render(<BillIcon id={icon.id} />);
      const svg = container.querySelector('svg');
      expect(svg, icon.id).toBeTruthy();
      expect(svg?.getAttribute('aria-hidden')).toBe('true');
      expect(svg?.childElementCount, icon.id).toBeGreaterThan(0);
      unmount();
    }
  });
});

describe('BillBadge', () => {
  it('draws nothing for a bill with no icon and no colour', () => {
    const { container } = render(<BillBadge bill={{ id: 'a' }} />);
    expect(container.firstChild).toBeNull();
  });
  it('draws the icon in the bill colour', () => {
    const { container } = render(<BillBadge bill={{ id: 'a', icon: 'home', color: 'red' }} />);
    const badge = container.querySelector('.bill-badge') as HTMLElement;
    expect(badge.querySelector('svg')).toBeTruthy();
    expect(badge.style.getPropertyValue('--badge')).toBe('var(--cal-red)');
  });
  it('draws a plain dot when only a colour is set, and ignores an unknown icon', () => {
    const { container } = render(<BillBadge bill={{ id: 'a', color: 'pink', icon: 'rocket' }} />);
    expect(container.querySelector('.bill-badge-dot')).toBeTruthy();
    expect(container.querySelector('svg')).toBeNull();
  });
});

describe('BillBadge for paychecks and set-asides', () => {
  it('uses the fallback colour when the item has an icon but no colour, and its own colour when it has one', () => {
    const plain = render(<BillBadge bill={{ id: 'p', icon: 'bolt' }} fallback="red" />);
    expect((plain.container.querySelector('.bill-badge') as HTMLElement).style.getPropertyValue('--badge')).toBe('red');
    plain.unmount();
    const own = render(<BillBadge bill={{ id: 'p', icon: 'bolt', color: 'teal' }} fallback="red" />);
    expect((own.container.querySelector('.bill-badge') as HTMLElement).style.getPropertyValue('--badge')).toBe('var(--cal-teal)');
  });
  it('draws a stored #hex colour as a dot and still draws nothing for a plain item', () => {
    const hex = render(<BillBadge bill={{ id: 'p', color: '#abc' }} fallback="red" />);
    expect(hex.container.querySelector('.bill-badge-dot')).toBeTruthy();
    hex.unmount();
    const none = render(<BillBadge bill={{ id: 'p' }} fallback="red" />);
    expect(none.container.firstChild).toBeNull();
  });
});
