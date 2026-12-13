import { relative } from 'node:path';

import type { CapabilityContext } from '../../kernel/operation';
import { readTargetEnvironmentFile, resolveCloudflareAccountCredentials, targetEnvironmentFileName, type Target } from '@daoyuan/cli/target';
import * as Effect from 'effect/Effect';
import { awaitPort } from '@daoyuan/effect-kit/ports';

/** The Worker's Cloudflare account credentials: the environment, else its `.env.cloudflare.<target>`. */
export const workerAccount = Effect.fn('ops-cli.deploy.worker-account')(function* (context: CapabilityContext, target: Target) {
  const workspace = relative(context.repositoryRoot, context.workspaceRoot);
  const file = yield* awaitPort(readTargetEnvironmentFile(context.workspaceRoot, 'cloudflare', target));
  return resolveCloudflareAccountCredentials(context.environment, file, targetEnvironmentFileName(workspace, 'cloudflare', target));
});
