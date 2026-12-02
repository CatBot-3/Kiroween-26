import { PROVIDERS } from './providers/catalog.ts';
import { loadConfig } from './config.ts';
import { loadEnvFile } from './envFile.ts';
import { makeProvider } from './providers/index.ts';
import { createBridge } from './server.ts';

const fromFile = loadEnvFile();
let config;
let provider;
try {
  config = loadConfig();
  provider = makeProvider(config);
} catch (err) {
  // Messages name variables, never their values.
  console.error(`GhostLine bridge: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
}
const server = createBridge({ config, provider });
server.listen(config.port, () => {
  const p = PROVIDERS[config.provider];
  console.log(
    `GhostLine bridge on :${config.port}  Medium ${config.enabled ? 'ENABLED' : 'DISABLED (set MEDIUM_ENABLED=true)'}  ` +
      `provider=${p.label}${config.model ? ` model=${config.model}` : ''}${fromFile ? '  (config: apps/bridge/.env)' : ''}`,
  );
});
