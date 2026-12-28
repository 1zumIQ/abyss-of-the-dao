import { globSync } from 'node:fs';
import { matchesGlob } from 'node:path';
import { fileURLToPath } from 'node:url';

import { vitestMaxWorkers, vitestProbeMaxWorkers } from '@daoyuan/config/testing/vitest-budget';
import { VitestProfileReporter } from '@daoyuan/config/testing/vitest-profile-reporter';
import { configDefaults, defineConfig, mergeConfig, type ViteUserConfig } from 'vitest/config';

// Resolve the test double in its consumer. The AI SDK and tool adapters
// stay real, only modules requiring the Workers runtime are replaced.
export function agentsSdkAlias(stub: string) {
  return {
    find: /^(?:agents|@cloudflare\/computer(?:\/backends\/codemode)?|@cloudflare\/think(?:\/workflows)?)$/u,
    replacement: fileURLToPath(stub),
  };
}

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
  /**
   * Unit suites by the application module they test. Each group is the Vitest
   * project `unit:<name>`, which the workspace's `test:unit:<name>` Turbo task
   * runs with inputs that name only the files and dependencies its suites load;
   * Verification's `test-groups` suite checks those inputs. Patterns are globs
   * relative to `root`, and one that starts with `!` keeps matching suites out
   * of the group. A suite no group claims stays in `unit`, whose task hashes
   * the whole workspace.
   */
  groups?: Readonly<{ root: URL; suites: Readonly<Record<string, readonly string[]>> }>;
};

/**
 * Set by Verification to list the inventory as it was before the groups
 * existed: with it, every grouped suite is back in `unit`.
 */
const ungrouped = process.env.DAOYUAN_VITEST_UNGROUPED === 'true';

const vitestSetup = '@daoyuan/config/testing/vitest-setup';
const failOnUnexpectedConsole = '@daoyuan/config/testing/fail-on-unexpected-console';
const serverOnlyMarker = fileURLToPath(import.meta.resolve('@daoyuan/config/testing/server-only'));
// Set by `pnpm profile:tests`; profiling adds a reporter and changes nothing else.
const profileDirectory = process.env.DAOYUAN_TEST_PROFILE_DIR;

// Vitest reads project file lists as globs; group members are literal paths.
const literalGlob = (file: string) => file.replace(/[*?[\]{}()!+@\\]/gu, '\\$&');

/**
 * The suites each group claims: the included suites, other than probes, that
 * match one of its patterns and none of its exclusions. A suite two groups
 * claim, or a group or pattern that claims nothing, is a configuration error.
 */
export function groupSuites(
  directory: string,
  include: readonly string[],
  exclude: readonly string[],
  suites: Readonly<Record<string, readonly string[]>>,
): Record<string, string[]> {
  const files = globSync([...include], { cwd: directory })
    .map((file) => file.split('\\').join('/'))
    .filter((file) => !exclude.some((pattern) => matchesGlob(file, pattern)))
    .sort();
  const claims = Object.fromEntries(Object.keys(suites).map((name) => [name, [] as string[]]));
  const problems: string[] = [];
  for (const file of files) {
    const owners = Object.entries(suites).filter(([, patterns]) => (
      patterns.some((pattern) => !pattern.startsWith('!') && matchesGlob(file, pattern))
      && !patterns.some((pattern) => pattern.startsWith('!') && matchesGlob(file, pattern.slice(1)))
    )).map(([name]) => name);
    if (owners.length > 1) problems.push(`${file} is in groups ${owners.join(', ')}`);
    for (const owner of owners) claims[owner]!.push(file);
  }
  for (const [name, patterns] of Object.entries(suites)) {
    for (const pattern of patterns) {
      const negated = pattern.startsWith('!');
      const glob = negated ? pattern.slice(1) : pattern;
      if (!files.some((file) => matchesGlob(file, glob))) problems.push(`${name}: ${pattern} matches no suite`);
    }
  }
  if (problems.length > 0) throw new Error(`Invalid unit test groups:\n${problems.join('\n')}`);
  return claims;
}

/**
 * Splits a configuration's suites into the `unit` project, a `unit:<name>`
 * project for each group and the `probes` project, so every included suite
 * lands in exactly one of them. Verification's repo-probes suite checks that
 * each workerd or heap-capped suite is listed, and its repo-imports suite that
 * the groups keep the inventory and load only their task's inputs.
 */
function withUnitProjects(
  config: ViteUserConfig,
  probes: readonly string[] | undefined,
  groups: DaoyuanVitestOptions['groups'],
): ViteUserConfig {
  const { include, exclude, ...test } = config.test ?? {};
  const baseExclude = [...(exclude ?? configDefaults.exclude)];
  const grouped = groups === undefined || ungrouped
    ? {}
    : groupSuites(fileURLToPath(groups.root), include ?? configDefaults.include, [...baseExclude, ...probes ?? []], groups.suites);
  const members = Object.values(grouped).flat().map(literalGlob);
  return {
    ...config,
    test: {
      ...test,
      projects: [
        { extends: true, test: { name: 'unit', include, exclude: [...baseExclude, ...probes ?? [], ...members] } },
        ...Object.entries(grouped).map(([name, files]) => ({
          extends: true,
          test: { name: `unit:${name}`, include: files.map(literalGlob), exclude: baseExclude },
        })),
        ...probes === undefined ? [] : [{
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
        }],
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
  { heavy = false, probes, groups }: DaoyuanVitestOptions = {},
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
  return probes === undefined && groups === undefined ? merged : withUnitProjects(merged, probes, groups);
}
