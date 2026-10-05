import { loadConfig } from '../../src/config.ts';

/** Default configuration (no config file, no env overrides) for in-process M8 tests. */
export const config = loadConfig({ cwd: process.cwd(), env: {} });
