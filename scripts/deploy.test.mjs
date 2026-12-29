import { describe, expect, it } from 'vitest';
import { deploySteps } from './deploy.mjs';

const SHA = 'a'.repeat(40);

describe('deploySteps', () => {
  const steps = deploySteps(SHA);
  it('deploys unaliased with the sha stamped', () => {
    expect(steps[0]).toBe(
      `vercel deploy --prod --skip-domain --yes --scope fawxzzy --build-env VERCEL_GIT_COMMIT_SHA=${SHA}`,
    );
  });
  it('probes app-version.json for the sha', () => {
    expect(steps[1]).toContain('/app-version.json');
    expect(steps[1]).toContain(`buildId === ${SHA}`);
  });
  it('aliases then offers a rollback', () => {
    expect(steps[2]).toBe('vercel alias set <url> finance.fawxzzy.com --scope fawxzzy');
    expect(steps[3]).toContain('rollback');
    expect(steps).toHaveLength(4);
  });
  it.each(['', 'abc123', 'A'.repeat(40), undefined])('rejects bad sha %s', (bad) => {
    expect(() => deploySteps(bad)).toThrow('40-character');
  });
});
