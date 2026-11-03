import { defineOperationContract, switchFlag } from '@daoyuan/cli/operation';
import { targetSchema } from '@daoyuan/cli/target';
import { z } from 'zod';

import { implementedBy } from '../owners';

/** App Worker delivery; contracts only, so `--help` loads no build code. */
const app = <const Name extends string>(name: Name) => z.literal(name).describe('App whose Worker is addressed');

export const wikiDeployCheckContract = defineOperationContract({
  id: 'wiki.deploy.check',
  summary: 'Build the Wiki Worker bundle and dry-run its version upload',
  input: z.strictObject({ target: targetSchema, app: app('wiki') }),
  mutating: false,
  runtime: implementedBy('wiki', ['deploy', 'check']),
  timeoutMs: 1_800_000,
});

export const workshopDeployCheckContract = defineOperationContract({
  id: 'workshop.deploy.check',
  summary: 'Prepare and build the Workshop Worker bundle and dry-run its deploy',
  input: z.strictObject({ target: targetSchema, app: app('workshop') }),
  mutating: false,
  runtime: implementedBy('workshop', ['deploy', 'check']),
  timeoutMs: 2_400_000,
});

export const notificationWorkerDeployCheckContract = defineOperationContract({
  id: 'notification-worker.deploy.check',
  summary: 'Bundle the Notification Worker and dry-run its deploy',
  input: z.strictObject({ target: targetSchema, app: app('notifications') }),
  mutating: false,
  runtime: implementedBy('notification-worker', ['deploy', 'check']),
  timeoutMs: 600_000,
});

export const checkIpDeployCheckContract = defineOperationContract({
  id: 'check-ip.deploy.check',
  summary: 'Bundle the Check IP Worker and dry-run its deploy (single environment)',
  input: z.strictObject({ app: app('check-ip') }),
  mutating: false,
  runtime: implementedBy('check-ip', ['deploy', 'check']),
  timeoutMs: 600_000,
});

export const wikiDeployRollbackContract = defineOperationContract({
  id: 'wiki.deploy.rollback',
  summary: 'Report the Wiki Worker rollback; with --apply, roll back to the version',
  input: z.strictObject({
    target: targetSchema,
    app: app('wiki'),
    version: z.uuid().describe('Previously deployed Worker version UUID'),
    apply: switchFlag('Roll the Worker back to the version'),
  }),
  mutating: true,
  runtime: implementedBy('wiki', ['deploy', 'rollback']),
  timeoutMs: 600_000,
});
