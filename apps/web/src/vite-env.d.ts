/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Bridge API base, e.g. https://bridge.example.org/api. Default: same-origin /api. */
  readonly VITE_BRIDGE_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
