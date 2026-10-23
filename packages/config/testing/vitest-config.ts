import { fileURLToPath } from 'node:url';

import { vitestMaxWorkers } from '@daoyuan/config/testing/vitest-budget';
import { defineConfig, mergeConfig, type ViteUserConfig } from 'vitest/config';

export type DaoyuanVitestOptions = {
  /**
   * The pool is heavy enough to compete for cores with the other heavy pools
   * during the root check, so it uses the shared worker budget. Forks are
   * the default; a workspace can opt into a different compatible pool.
   */
  heavy?: boolean;
  /**
   * Why this configuration's tests may write unexpected console warnings or
   * errors. Leave unset so such output fails the test that wrote it.
   */
  allowUnexpectedConsole?: string;
};

const vitestSetup = '@daoyuan/config/testing/vitest-setup';
const failOnUnexpectedConsole = '@daoyuan/config/testing/fail-on-unexpected-console';
const serverOnlyMarker = fileURLToPath(import.meta.resolve('@daoyuan/config/testing/server-only'));

/**
 * The runner-wide defaults every Vitest configuration builds on. A package
 * configuration adds its include patterns, environment and genuine
 * exceptions, each with a comment. Its setup files run after the shared DOM
 * setup and before the console guard, which therefore also sees their output.
 */
export function defineDaoyuanVitestConfig(
  config: ViteUserConfig,
  { heavy = false, allowUnexpectedConsole }: DaoyuanVitestOptions = {},
): ViteUserConfig {
  const { setupFiles, ...test } = config.test ?? {};
  const ownSetupFiles = typeof setupFiles === 'string' ? [setupFiles] : setupFiles ?? [];
  return mergeConfig(defineConfig({
    resolve: {
      // Server modules import the `server-only` marker, which throws outside
      // a React Server Components build; tests load them as plain modules.
      alias: [{ find: /^server-only$/u, replacement: serverOnlyMarker }],
    },
    test: {
      globals: false,
      clearMocks: true,
      // Every test pool shares the machine with the others during the root
      // check, so a test that is fast alone can exceed Vitest's 5 s default.
      testTimeout: 30_000,
      hookTimeout: 30_000,
      ...(heavy ? { pool: 'forks', maxWorkers: vitestMaxWorkers } : {}),
    },
  }), {
    ...config,
    test: {
      ...test,
      setupFiles: [
        vitestSetup,
        ...ownSetupFiles,
        ...(allowUnexpectedConsole === undefined ? [failOnUnexpectedConsole] : []),
      ],
    },
  });
}
