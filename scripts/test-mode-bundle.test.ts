// @vitest-environment node
// Test mode must not exist in a production build (spec: "gated off for real users").
// Builds the app twice into a temp folder and greps the output.
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build } from 'vite';
import { afterAll, describe, expect, it } from 'vitest';

const out = mkdtempSync(join(tmpdir(), 'finance-bundle-'));
afterAll(() => rmSync(out, { recursive: true, force: true }));

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : [path];
  });
}
function bundleText(dir: string): string {
  return files(dir)
    .filter((file) => file.endsWith('.js') || file.endsWith('.css'))
    .map((file) => readFileSync(file, 'utf8'))
    .join('\n');
}
async function buildTo(name: string, testFlag: string | undefined): Promise<string> {
  const outDir = join(out, name);
  if (testFlag === undefined) delete process.env.VITE_TEST_MODE;
  else process.env.VITE_TEST_MODE = testFlag;
  await build({ logLevel: 'silent', mode: 'production', build: { outDir, emptyOutDir: true } });
  return bundleText(outDir);
}

describe('test mode in the build', () => {
  it('is absent from a production build and present when the build flag is set', async () => {
    const saved = process.env.VITE_TEST_MODE;
    const savedNodeEnv = process.env.NODE_ENV;
    const savedDefault = process.env.VITE_DESIGN_DEFAULT;
    process.env.VITE_DESIGN_DEFAULT = 'vault'; // a preview default must still leave production untouched
    process.env.NODE_ENV = 'production'; // vitest sets 'test', which would make Vite build dev code
    try {
      const prod = await buildTo('prod', undefined);
      expect(prod).not.toContain('__finance');
      expect(prod).not.toContain('Made-up sample data');
      expect(prod).not.toContain('Sample Paycheck');
      // The account-state switcher (fake signed-in views) is test mode too: no made-up email or state ids in production.
      for (const text of ['person@example.test', 'sign-in-refused', 'import-offer-problem', 'Account state']) expect(prod, text).not.toContain(text);
      expect(prod.length).toBeGreaterThan(10_000); // it really built the app
      // Design previews (?design=) are dev/test only: no switch code and no design stylesheet ships in production.
      for (const text of ['data-fx-design', 'fin.design']) expect(prod, text).not.toContain(text);
      const flagged = await buildTo('flagged', '1');
      expect(flagged).toContain('__finance');
      expect(flagged).toContain('fin.design');
      expect(flagged).toMatch(/data-fx-design=["']?vault/); // minifiers may drop the quotes
      expect(flagged).toContain('import-offer-problem');
    } finally {
      process.env.NODE_ENV = savedNodeEnv;
      if (savedDefault === undefined) delete process.env.VITE_DESIGN_DEFAULT;
      else process.env.VITE_DESIGN_DEFAULT = savedDefault;
      if (saved === undefined) delete process.env.VITE_TEST_MODE;
      else process.env.VITE_TEST_MODE = saved;
    }
  }, 60_000);
});
