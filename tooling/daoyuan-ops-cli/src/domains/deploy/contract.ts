import { switchFlag } from '@daoyuan/cli/operation';
import { targetSchema } from '@daoyuan/cli/target';
import { z } from 'zod';

import { defineOperationContract, eachWorker } from '../../kernel/operation';

/**
 * Worker delivery over every App that declares a Worker; contracts only, so
 * `--help` loads no build code. Keep the names in step with the declarations.
 */
const worker = z.enum(['check-ip', 'notifications', 'wiki', 'workshop']);

export const deployCheckContract = defineOperationContract({
  id: 'deploy.check',
  summary: 'Build each declared Worker bundle and dry-run its deploy (every Worker without --worker)',
  input: z.strictObject({
    target: targetSchema,
    worker: worker.optional().describe('Worker to check (default: every Worker in the target)'),
  }),
  mutating: false,
  runsIn: eachWorker('deploy'),
  timeoutMs: 2_400_000,
});

export const deployRollbackContract = defineOperationContract({
  id: 'deploy.rollback',
  summary: 'Report a Worker rollback; with --apply, roll the Worker back to the version',
  input: z.strictObject({
    target: targetSchema,
    worker: worker.describe('Worker to roll back'),
    version: z.uuid().describe('Previously deployed Worker version UUID'),
    apply: switchFlag('Roll the Worker back to the version'),
  }),
  mutating: true,
  runsIn: eachWorker(),
  timeoutMs: 600_000,
});
