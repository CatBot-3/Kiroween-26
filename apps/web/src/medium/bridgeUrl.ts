/**
 * Base URL of the bridge API. Set VITE_BRIDGE_URL at build time when the bridge runs on
 * another origin (for example https://ghostline-bridge.onrender.com/api). Default: the
 * same origin's /api (Vite dev and preview proxy it to localhost:8787).
 */
export function bridgeApiBase(raw: string | undefined = import.meta.env.VITE_BRIDGE_URL): string {
  const v = (raw ?? '').trim();
  return (v || '/api').replace(/\/+$/, '');
}
