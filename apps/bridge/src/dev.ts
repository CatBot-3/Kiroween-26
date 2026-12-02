// Local development: Medium on, offline mock provider, unless the environment says otherwise.
process.env.MEDIUM_ENABLED ??= 'true';
process.env.MEDIUM_PROVIDER ??= 'mock';
await import('./main.ts');
export {};
