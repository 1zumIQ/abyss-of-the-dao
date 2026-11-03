import { defineOperationContract } from '@daoyuan/cli/operation';
import { targetSchema } from '@daoyuan/cli/target';
import { z } from 'zod';

/** Workshop Worker delivery; contracts only, so `--help` loads no build code. */
export const workshopDeployCheckContract = defineOperationContract({
  id: 'workshop.deploy.check',
  summary: 'Prepare and build the Workshop Worker bundle and dry-run its deploy',
  input: z.strictObject({ target: targetSchema, app: z.literal('workshop').describe('App whose Worker is addressed') }),
  mutating: false,
  runtime: { workspace: 'apps/workshop' },
  timeoutMs: 2_400_000,
});
