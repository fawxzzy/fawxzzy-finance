import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';
import { createMemoryRepository } from './data/memory-repository';
import { createFinanceStore } from './shell/store';

vi.stubGlobal('__BUILD_ID__', 'dev');
afterEach(cleanup);

describe('App', () => {
  it('opens on the Cycle screen with the bottom nav', async () => {
    const store = createFinanceStore({ repository: createMemoryRepository(), today: '2027-01-18' });
    render(<App store={store} />);
    expect(await screen.findByRole('heading', { name: 'Cycle', level: 1 })).toBeTruthy();
    expect(screen.getByRole('navigation', { name: 'Main' })).toBeTruthy();
  });
});
