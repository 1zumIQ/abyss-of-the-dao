import { blocked, type OperationContext } from '@daoyuan/cli/operation';
import type { Target } from '@daoyuan/cli/target';

import { readCloudflareEnvironment } from '../../environment/cloudflare-environment';
import { cloudflareCredentialsSchema } from '../../storage/bucket-cors';

export type WorkshopCloudflareCredentials = Readonly<{
  CLOUDFLARE_ACCOUNT_ID: string;
  CLOUDFLARE_API_TOKEN: string;
}>;

const credentialNames = ['CLOUDFLARE_ACCOUNT_ID', 'CLOUDFLARE_API_TOKEN'] as const;

/**
 * The target account's Cloudflare credentials from the operation environment
 * over `apps/workshop/.env.cloudflare.<target>`, as the legacy sync scripts
 * read them. Failures name variables, never their values.
 */
export async function workshopCloudflareCredentials(
  context: OperationContext,
  target: Target,
): Promise<WorkshopCloudflareCredentials> {
  let values: Readonly<Record<string, string>>;
  try {
    values = await readCloudflareEnvironment(context.workspaceRoot, target, context.environment);
  } catch {
    throw blocked('DAOYUAN_WORKSHOP_DEPLOYMENT_ENV_FILE names an unreadable Cloudflare environment file', {
      missing: ['DAOYUAN_WORKSHOP_DEPLOYMENT_ENV_FILE'],
    });
  }
  const parsed = cloudflareCredentialsSchema.safeParse(values);
  if (parsed.success) return parsed.data;
  const missing = credentialNames.filter((name) => (
    parsed.error.issues.some(({ path }) => path[0] === name)
  ));
  throw blocked(
    `Workshop ${target} Cloudflare credentials are missing or invalid in the environment or apps/workshop/.env.cloudflare.${target}`,
    { missing },
  );
}
