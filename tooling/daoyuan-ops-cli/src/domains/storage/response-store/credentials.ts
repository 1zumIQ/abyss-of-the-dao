import { resolve } from 'node:path';

import type { OperationContext } from '@daoyuan/cli/operation';
import {
  readTargetEnvironmentFile,
  resolveCloudflareAccountCredentials,
  targetEnvironmentFileName,
} from '@daoyuan/cli/target';

import type { CacheApp, CacheTarget } from '@daoyuan/response-store-tooling/cloudflare';
import type { RetentionCredentials } from '@daoyuan/response-store-tooling/plan';

/**
 * Cloudflare credentials for one app and target: the operation environment,
 * else the app's `.env.cloudflare.<target>` file.
 */
export async function resolveRetentionCredentials(
  context: OperationContext,
  app: CacheApp,
  target: CacheTarget,
): Promise<RetentionCredentials> {
  const workspace = `apps/${app}`;
  const file = await readTargetEnvironmentFile(resolve(context.repositoryRoot, workspace), 'cloudflare', target);
  const { accountId, apiToken } = resolveCloudflareAccountCredentials(
    context.environment,
    file,
    targetEnvironmentFileName(workspace, 'cloudflare', target),
  );
  return { accountId, token: apiToken };
}
