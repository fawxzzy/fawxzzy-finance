import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { LookPicker, type LookValue } from './LookPicker';

afterEach(cleanup);

/** A form that merges patches with a functional update, the way every caller must. */
function Form({ noneLabel }: { noneLabel?: string }) {
  const [value, setValue] = useState<LookValue>({ icon: '', color: '' });
  return (
    <>
      <LookPicker idPrefix="t" value={value} onChange={(patch) => setValue((current) => ({ ...current, ...patch }))} {...(noneLabel ? { colorNoneLabel: noneLabel } : {}) } />
      <output data-testid="out">{`${value.icon}|${value.color}`}</output>
    </>
  );
}

describe('LookPicker', () => {
  it('keeps both choices when an icon is tapped and a color right after', () => {
    render(<Form />);
    fireEvent.click(screen.getByRole('button', { name: 'Shopping' }));
    fireEvent.click(screen.getByRole('button', { name: 'Teal' }));
    expect(screen.getByTestId('out').textContent).toBe('cart|teal');
    fireEvent.click(screen.getByRole('button', { name: 'Blue' }));
    fireEvent.click(screen.getByRole('button', { name: 'Health' }));
    expect(screen.getByTestId('out').textContent).toBe('heart|blue');
  });
  it('marks the pressed choice, offers None for both and names the no-color button as asked', () => {
    render(<Form noneLabel="Automatic" />);
    fireEvent.click(screen.getByRole('button', { name: 'Car' }));
    expect(screen.getByRole('button', { name: 'Car' }).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Red' }));
    fireEvent.click(screen.getByRole('button', { name: 'Automatic' }));
    expect(screen.getByTestId('out').textContent).toBe('car|');
    fireEvent.click(screen.getAllByRole('button', { name: 'None' })[0] as HTMLElement);
    expect(screen.getByTestId('out').textContent).toBe('|');
  });
});
