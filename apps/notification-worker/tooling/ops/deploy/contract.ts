import { defineOperationContract } from '@daoyuan/cli/operation';
import { targetSchema } from '@daoyuan/cli/target';
import { z } from 'zod';

/** Notification Worker delivery; contracts only, so `--help` loads no Wrangler code. */
export const notificationWorkerDeployCheckContract = defineOperationContract({
  id: 'notification-worker.deploy.check',
  summary: 'Bundle the Notification Worker and dry-run its deploy',
  input: z.strictObject({ target: targetSchema, app: z.literal('notifications').describe('App whose Worker is addressed') }),
  mutating: false,
  runtime: { workspace: 'apps/notification-worker' },
  timeoutMs: 600_000,
});
