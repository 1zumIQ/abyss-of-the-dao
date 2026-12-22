import { relative } from 'node:path';

import { readCloudflareAccountCredentials, type Target } from '@daoyuan/cli/target';

import type { CapabilityContext } from '../../kernel/operation';

/** The Worker's Cloudflare account credentials: the environment, else its `.env.cloudflare.<target>`. */
export function workerAccount({ repositoryRoot, workspaceRoot, environment }: CapabilityContext, target: Target) {
  return readCloudflareAccountCredentials({
    repositoryRoot, workspace: relative(repositoryRoot, workspaceRoot), target, environment,
  });
}
