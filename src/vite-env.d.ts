/// <reference types="vite/client" />

declare const __BUILD_ID__: string;

interface ImportMetaEnv {
  /** "1" in builds that may offer test mode (preview and emulation builds). Never set for production. */
  readonly VITE_TEST_MODE?: string;
}
