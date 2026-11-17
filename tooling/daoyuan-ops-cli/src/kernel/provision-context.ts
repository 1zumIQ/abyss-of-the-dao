import type { OperationContext } from '@daoyuan/cli/operation';

import type { ProvisionContext } from '@daoyuan/app-manifest/provisions';

/** What a capability hands the App libraries it calls. */
export function provisionContext(context: OperationContext): ProvisionContext {
  return {
    workspaceRoot: context.workspaceRoot,
    repositoryRoot: context.repositoryRoot,
    environment: context.environment,
    log: (message) => context.log.info(message),
    signal: context.signal,
  };
}
