import { resolve } from 'node:path';

import { blocked, type OperationContext } from '@daoyuan/cli/operation';
import { readTargetEnvironmentFile } from '@daoyuan/cli/target';

import type { CacheApp, CacheTarget } from '../cloudflare';
import { RETENTION_CREDENTIAL_NAMES, retentionCredentials, type RetentionCredentials } from './plan';

/**
 * Cloudflare credentials for one app and target: the operation environment
 * when it holds both, else the app's `.env.cloudflare.<target>` file.
 */
export async function resolveRetentionCredentials(
  context: OperationContext,
  app: CacheApp,
  target: CacheTarget,
): Promise<RetentionCredentials> {
  const fromEnvironment = retentionCredentials(context.environment);
  if (fromEnvironment) return fromEnvironment;
  const file = await readTargetEnvironmentFile(resolve(context.repositoryRoot, 'apps', app), 'cloudflare', target);
  const fromFile = file ? retentionCredentials(file) : null;
  if (fromFile) return fromFile;
  throw blocked(
    `Response Store retention requires CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN in the environment or apps/${
      app}/.env.cloudflare.${target}`,
    { missing: [...RETENTION_CREDENTIAL_NAMES] },
  );
}
