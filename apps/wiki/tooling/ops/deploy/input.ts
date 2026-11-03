import { constants } from 'node:fs';
import { access } from 'node:fs/promises';
import { resolve } from 'node:path';

import { blocked } from '@daoyuan/cli/operation';
import { requireTargetEnvironmentFile, type Target } from '@daoyuan/cli/target';

/** Blocks when the untracked `.env.cloudflare.<target>` deployment input is unreadable. */
export async function assertWikiDeploymentInput(workspaceRoot: string, target: Target): Promise<void> {
  await requireTargetEnvironmentFile({ workspaceRoot, workspace: 'apps/wiki', kind: 'cloudflare', target });
}

/** Wrangler rollback reads the Worker identity from the built bundle's config. */
export async function assertWikiBuiltBundle(workspaceRoot: string, target: Target): Promise<void> {
  try {
    await access(resolve(workspaceRoot, 'dist/server/wrangler.json'), constants.R_OK);
  } catch {
    throw blocked(`The Wiki Worker bundle is not built; run daoyuan deploy check --target ${target} --app wiki first`, {
      missing: ['apps/wiki/dist/server/wrangler.json'],
    });
  }
}
