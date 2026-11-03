import { blocked, type OperationContext } from '@daoyuan/cli/operation';
import {
  resolveCloudflareAccountCredentials,
  targetEnvironmentFileName,
  type CloudflareAccountCredentials,
  type Target,
} from '@daoyuan/cli/target';

import { readCloudflareEnvironment } from '../../environment/cloudflare-environment';

const DEPLOYMENT_ENV_FILE = 'DAOYUAN_WORKSHOP_DEPLOYMENT_ENV_FILE';

/**
 * The target account's Cloudflare credentials from the operation environment
 * over `apps/workshop/.env.cloudflare.<target>` (or the file
 * `DAOYUAN_WORKSHOP_DEPLOYMENT_ENV_FILE` names), as the legacy sync scripts
 * read them. Failures name variables, never their values.
 */
export async function workshopCloudflareCredentials(
  context: OperationContext,
  target: Target,
): Promise<CloudflareAccountCredentials> {
  let file: Readonly<Record<string, string>>;
  try {
    // Only the override is passed, so the map holds the file's values alone.
    file = await readCloudflareEnvironment(context.workspaceRoot, target, {
      [DEPLOYMENT_ENV_FILE]: context.environment[DEPLOYMENT_ENV_FILE],
    });
  } catch {
    throw blocked(`${DEPLOYMENT_ENV_FILE} names an unreadable Cloudflare environment file`, {
      missing: [DEPLOYMENT_ENV_FILE],
    });
  }
  return resolveCloudflareAccountCredentials(
    context.environment,
    file,
    context.environment[DEPLOYMENT_ENV_FILE] ? DEPLOYMENT_ENV_FILE : targetEnvironmentFileName('apps/workshop', 'cloudflare', target),
  );
}
