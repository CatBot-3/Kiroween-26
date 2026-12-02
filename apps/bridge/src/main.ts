import { loadConfig } from './config.ts';
import { makeProvider } from './providers/index.ts';
import { createBridge } from './server.ts';

const config = loadConfig();
const server = createBridge({ config, provider: makeProvider(config) });
server.listen(config.port, () => {
  console.log(
    `GhostLine bridge on :${config.port}  Medium ${config.enabled ? 'ENABLED' : 'DISABLED (set MEDIUM_ENABLED=true)'}  provider=${config.provider}`,
  );
});
