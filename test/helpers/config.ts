import { loadConfig } from '../../src/config.ts';

/** Default configuration (no config file, no env overrides) for in-process tests. */
export const testConfig = () => loadConfig({ cwd: process.cwd(), env: {} });
