import { relative } from 'node:path';

import type { CapabilityContext } from '../../kernel/operation';
import { readTargetEnvironmentFile, resolveCloudflareAccountCredentials, targetEnvironmentFileName, type Target } from '@daoyuan/cli/target';

/** The Worker's Cloudflare account credentials: the environment, else its `.env.cloudflare.<target>`. */
export async function workerAccount(context: CapabilityContext, target: Target) {
  const workspace = relative(context.repositoryRoot, context.workspaceRoot);
  const file = await readTargetEnvironmentFile(context.workspaceRoot, 'cloudflare', target);
  return resolveCloudflareAccountCredentials(context.environment, file, targetEnvironmentFileName(workspace, 'cloudflare', target));
}
