import { blocked } from '@daoyuan/cli/operation';
import {
  resolveCloudflareAccountCredentials,
  targetEnvironmentFileName,
  type CloudflareAccountCredentials,
  type Target,
} from '@daoyuan/cli/target';
import type { BucketCorsProvision, ProvisionContext } from '@daoyuan/app-manifest/provisions';

import { readCloudflareEnvironment } from '../environment/cloudflare-environment';
import { createWranglerCorsDependencies, syncBucketCors, workshopBucketCorsConfiguration } from './bucket-cors';

const DEPLOYMENT_ENV_FILE = 'DAOYUAN_WORKSHOP_DEPLOYMENT_ENV_FILE';

/**
 * The target account's Cloudflare credentials from the operation environment
 * over `apps/workshop/.env.cloudflare.<target>` (or the file
 * `DAOYUAN_WORKSHOP_DEPLOYMENT_ENV_FILE` names), as the legacy sync scripts
 * read them. Failures name variables, never their values.
 */
export async function workshopCloudflareCredentials(
  target: Target,
  context: ProvisionContext,
): Promise<CloudflareAccountCredentials> {
  let file: Readonly<Record<string, string>>;
  try {
    // Only the override is passed, so the map holds the file's values alone.
    file = await readCloudflareEnvironment(context.workspaceRoot, target, {
      [DEPLOYMENT_ENV_FILE]: context.environment[DEPLOYMENT_ENV_FILE],
    });
  } catch (cause) {
    throw blocked(`${DEPLOYMENT_ENV_FILE} names an unreadable Cloudflare environment file`, {
      missing: [DEPLOYMENT_ENV_FILE],
      cause,
    });
  }
  return resolveCloudflareAccountCredentials(
    context.environment,
    file,
    context.environment[DEPLOYMENT_ENV_FILE] ? DEPLOYMENT_ENV_FILE : targetEnvironmentFileName('apps/workshop', 'cloudflare', target),
  );
}

/** Workshop R2 bucket CORS policies, for `storage cors sync`. */
export const workshopBucketCors = {
  credentials: workshopCloudflareCredentials,
  async sync({ target, bucket, apply, credentials }, context) {
    const configuration = workshopBucketCorsConfiguration(bucket, target);
    const dependencies = createWranglerCorsDependencies(configuration, {
      credentials,
      baseEnvironment: context.environment,
      projectRoot: context.workspaceRoot,
      log: context.log,
    });
    return syncBucketCors(configuration, apply, dependencies);
  },
} satisfies BucketCorsProvision;
