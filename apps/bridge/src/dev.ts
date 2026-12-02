// Local development: Medium on and the offline mock provider, unless apps/bridge/.env
// or the environment says otherwise.
import { loadEnvFile } from './envFile.ts';

loadEnvFile();
process.env.MEDIUM_ENABLED ??= 'true';
process.env.MEDIUM_PROVIDER ??= 'mock';
await import('./main.ts');
