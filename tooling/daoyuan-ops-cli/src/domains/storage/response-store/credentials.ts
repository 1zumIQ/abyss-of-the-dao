import { resolve } from 'node:path';

import type { OperationContext } from '@daoyuan/cli/operation';
import {
  readTargetEnvironmentFile,
  resolveCloudflareAccountCredentials,
  targetEnvironmentFileName,
} from '@daoyuan/cli/target';

import type { CacheApp, CacheTarget } from '@daoyuan/response-store-tooling/cloudflare';
import type { RetentionCredentials } from '@daoyuan/response-store-tooling/plan';
import * as Effect from 'effect/Effect';
import { awaitPort } from '@daoyuan/effect-kit/ports';

/**
 * Cloudflare credentials for one app and target: the operation environment,
 * else the app's `.env.cloudflare.<target>` file.
 */
export const resolveRetentionCredentials = Effect.fn('ops-cli.storage.resolve-retention-credentials')(function* (
  context: OperationContext,
  app: CacheApp,
  target: CacheTarget,
): Effect.fn.Return<RetentionCredentials, unknown> {
  const workspace = `apps/${app}`;
  const file = yield* awaitPort(readTargetEnvironmentFile(resolve(context.repositoryRoot, workspace), 'cloudflare', target));
  const { accountId, apiToken } = resolveCloudflareAccountCredentials(
    context.environment,
    file,
    targetEnvironmentFileName(workspace, 'cloudflare', target),
  );
  return { accountId, token: apiToken };
});
