import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { KnipConfiguration, WorkspaceProjectConfig } from 'knip';
import { listWorkspaceDirs } from '../module-boundaries/workspaces.ts';

/**
 * Unused files, exports and dependencies across the workspace graph.
 *
 * This file holds the repository-wide policy: global ignores, the root
 * workspace, and the registration files every workspace has. Plugins discover
 * framework, test and config entries. Each workspace declares the entries only
 * reachable through esbuild `entryPoints`, Vitest aliases, Node `--import`
 * hooks, fixture servers or documented manual runbooks, with its own
 * dependency ignores and plugin settings, in a `knip.workspace.ts` at its
 * root, found through the pnpm-workspace.yaml listing that loads
 * `module-boundaries.ts`. Run from the repository root via
 * `pnpm validate:unused`.
 */
const workspaceKnipFile = 'knip.workspace.ts';

/** A workspace's own Knip settings: its value in Knip's `workspaces` map. */
export type WorkspaceKnipConfig = WorkspaceProjectConfig;

/**
 * Root files that a loader reads by path rather than importing: the boundary
 * registry, the frozen-fixture registrations, App declarations (which the CLI
 * kernel loads; see its `kernel/declarations.ts`), the lint ratchet baseline
 * (which the ratchet rules and `pnpm lint:baseline` read; see
 * `lint-baseline/baseline.mjs`), the workspace's own Oxlint overrides (which
 * `lint-config/oxlint.mjs` composes) and the Knip declaration itself. Each is
 * an entry of every workspace that has it.
 */
const registrationFiles = [
  'module-boundaries.ts',
  'frozen-fixtures.ts',
  'daoyuan.config.ts',
  'lint-baseline.json',
  'oxlint-overrides.json',
  workspaceKnipFile,
];

const repoRoot = fileURLToPath(new URL('../../../', import.meta.url));

async function loadWorkspaceKnipConfig(dir: string): Promise<WorkspaceKnipConfig> {
  const file = path.join(repoRoot, dir, workspaceKnipFile);
  if (!existsSync(file)) return {};
  const module = await import(pathToFileURL(file).href) as { default?: WorkspaceKnipConfig };
  if (!module.default || typeof module.default !== 'object') {
    throw new Error(`${dir}/${workspaceKnipFile} must default-export its Knip workspace settings.`);
  }
  return module.default;
}

export default async function knipConfig(): Promise<KnipConfiguration> {
  const workspaces: Record<string, WorkspaceKnipConfig> = {
    '.': {
      entry: ['.agents/hooks/*.cjs'],
      // The native toolchain lets pnpm build sharp from source when no
      // prebuilt binary matches; ESLint serves the root flat config to editors.
      ignoreDependencies: ['eslint', 'node-addon-api', 'node-gyp', 'sharp'],
      // The root native lint configuration loads Verification's JS plugins.
      oxlint: { config: ['.oxlintrc.json'] },
    },
  };
  for (const dir of listWorkspaceDirs(repoRoot)) {
    const { entry, ...settings } = await loadWorkspaceKnipConfig(dir);
    const registrations = registrationFiles.filter((file) => existsSync(path.join(repoRoot, dir, file)));
    workspaces[dir] = { ...settings, entry: [...registrations, ...(entry === undefined ? [] : [entry].flat())] };
  }
  return {
    ignoreDependencies: [
      // Keep its @babel/core subtree to preserve `next`'s optional peer context.
      // Removing it from apps splits Wiki's `vinext` from the copy resolved by
      // @vinext/cloudflare.
      'eslint-config-next',
    ],
    // Spawned by the cookie-auth fixture server to mint local TLS material.
    ignoreBinaries: ['openssl'],
    workspaces,
  };
}
