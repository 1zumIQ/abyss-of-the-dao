import type { OperationRuntime } from '@daoyuan/cli/operation';

/**
 * Workspaces that implement operations, and where. An operation's module
 * mirrors its command path under the owner's ops root, so `daoyuan storage
 * cors sync` implemented by Workshop is `apps/workshop/tooling/ops/storage/cors/sync.ts`.
 *
 * The CLI implements repository-wide operations itself. Every other owner
 * holds only the run adapters that must compile against its own tsconfig and
 * import conditions; contracts, commands and help stay in the CLI's domains.
 */
const OWNERS = {
  cli: { workspace: 'tooling/daoyuan-ops-cli', root: 'src/domains' },
  wiki: { workspace: 'apps/wiki', root: 'tooling/ops' },
  workshop: { workspace: 'apps/workshop', root: 'tooling/ops' },
  scripts: { workspace: 'apps/scripts', root: 'tooling/ops' },
  'notification-worker': { workspace: 'apps/notification-worker', root: 'tooling/ops' },
  'check-ip': { workspace: 'apps/check-ip', root: 'tooling/ops' },
  data: { workspace: 'packages/data', root: 'src/ops' },
  'response-store': { workspace: 'tooling/response-store', root: 'src/ops' },
} as const;

export type Owner = keyof typeof OWNERS;

/** The runtime of the operation `owner` implements for the command at `path`. */
export function implementedBy(
  owner: Owner,
  path: readonly string[],
  options: Readonly<{ conditions?: readonly string[] }> = {},
): OperationRuntime {
  const { workspace, root } = OWNERS[owner];
  return { workspace, module: `${root}/${path.join('/')}.ts`, ...options };
}
