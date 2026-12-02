import fc from 'fast-check';

// Fixed seed so property tests are reproducible in CI (steering testing.md).
// Override locally with FC_SEED=<n> to explore other inputs.
const seed = process.env.FC_SEED ? Number(process.env.FC_SEED) : 20261202;
fc.configureGlobal({ seed, numRuns: 50 });
