/// <reference types="vite/client" />

declare const __BUILD_ID__: string;

interface ImportMetaEnv {
  /** "1" in builds that may offer test mode (preview and emulation builds). Never set for production. */
  readonly VITE_TEST_MODE?: string;
  /** Main navigation default: `menu` (header drop-down, default) or `tabs` (bottom tab bar). `?nav=` overrides it. */
  readonly VITE_NAV?: string;
  /** Preview builds only (dev/test): the kit design shown when no ?design= is picked (i42: "vault"). */
  readonly VITE_DESIGN_DEFAULT?: string;
  /** Public project origin; with the anon key it turns sign-in on (src/account/config.ts). Absent = local-only. */
  readonly VITE_SUPABASE_URL?: string;
  readonly VITE_SUPABASE_ANON_KEY?: string;
  readonly VITE_OAUTH_CLIENT_ID?: string;
  readonly VITE_OAUTH_REDIRECT_URI?: string;
}
