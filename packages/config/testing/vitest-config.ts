import { fileURLToPath } from 'node:url';

import { vitestMaxWorkers, vitestProbeMaxWorkers } from '@daoyuan/config/testing/vitest-budget';
import { VitestProfileReporter } from '@daoyuan/config/testing/vitest-profile-reporter';
import { configDefaults, defineConfig, mergeConfig, type ViteUserConfig } from 'vitest/config';

export type DaoyuanVitestOptions = {
  /**
   * The pool is heavy enough to compete for cores with the other heavy pools
   * during the root check, so it uses the shared worker budget. Forks are
   * the default; a workspace can opt into a different compatible pool.
   */
  heavy?: boolean;
  /**
   * Suites, relative to the workspace, that start workerd or Miniflare or
   * run a Node subprocess under a capped heap. They form the `probes`
   * project, which the workspace's `test:probes` task runs on the probe
   * budget; the other included suites form the `unit` project of `test:unit`.
   */
  probes?: readonly string[];
};

const vitestSetup = '@daoyuan/config/testing/vitest-setup';
const failOnUnexpectedConsole = '@daoyuan/config/testing/fail-on-unexpected-console';
const serverOnlyMarker = fileURLToPath(import.meta.resolve('@daoyuan/config/testing/server-only'));
// Set by `pnpm profile:tests`; profiling adds a reporter and changes nothing else.
const profileDirectory = process.env.DAOYUAN_TEST_PROFILE_DIR;

/**
 * Splits a configuration's suites into the `unit` project and the `probes`
 * project, so every included suite lands in exactly one of them. Verification's
 * repo-probes suite checks that each workerd or heap-capped suite is listed.
 */
function withProbeProject(config: ViteUserConfig, probes: readonly string[]): ViteUserConfig {
  const { include, exclude, ...test } = config.test ?? {};
  return {
    ...config,
    test: {
      ...test,
      projects: [
        { extends: true, test: { name: 'unit', include, exclude: [...(exclude ?? configDefaults.exclude), ...probes] } },
        {
          extends: true,
          test: {
            name: 'probes',
            include: [...probes],
            ...(exclude === undefined ? {} : { exclude }),
            // Each probe file already drives its own workerd or Node process.
            pool: 'forks',
            maxWorkers: vitestProbeMaxWorkers,
            // Projects that differ in maxWorkers need their own group; probes run after the unit suites.
            sequence: { groupOrder: 1 },
          },
        },
      ],
    },
  };
}

/**
 * The runner-wide defaults every Vitest configuration builds on. A package
 * configuration adds its include patterns, environment and commented
 * exceptions. Its setup files run after the shared DOM setup and before the
 * console guard, which therefore also sees their output.
 */
export function defineDaoyuanVitestConfig(
  config: ViteUserConfig,
  { heavy = false, probes }: DaoyuanVitestOptions = {},
): ViteUserConfig {
  const { setupFiles, ...test } = config.test ?? {};
  const ownSetupFiles = typeof setupFiles === 'string' ? [setupFiles] : setupFiles ?? [];
  const merged = mergeConfig(defineConfig({
    resolve: {
      // Server modules import the `server-only` marker, which throws outside
      // a React Server Components build; tests load them as plain modules.
      alias: [{ find: /^server-only$/u, replacement: serverOnlyMarker }],
    },
    test: {
      globals: false,
      env: {
        DAOYUAN_PREVIEW_ORIGIN: 'https://preview.example.com',
        DAOYUAN_PREVIEW_SCRIPTS_ORIGIN: 'https://preview.scripts.example.com',
      },
      clearMocks: true,
      // Every test pool shares the machine with the others during the root
      // check, so a test that is fast alone can exceed Vitest's 5 s default.
      testTimeout: 30_000,
      hookTimeout: 30_000,
      ...(heavy ? { pool: 'forks', maxWorkers: vitestMaxWorkers } : {}),
      ...(profileDirectory ? { reporters: ['default', new VitestProfileReporter(profileDirectory)] } : {}),
    },
  }), {
    ...config,
    test: {
      ...test,
      setupFiles: [vitestSetup, ...ownSetupFiles, failOnUnexpectedConsole],
    },
  });
  return probes === undefined ? merged : withProbeProject(merged, probes);
}
