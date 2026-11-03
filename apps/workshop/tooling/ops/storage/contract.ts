import { defineOperationContract, switchFlag } from '@daoyuan/cli/operation';
import { targetSchema } from '@daoyuan/cli/target';
import { z } from 'zod';

/** Workshop R2 bucket policies; contracts only, so `--help` loads no storage code. */
export const storageCorsSyncContract = defineOperationContract({
  id: 'workshop.storage.cors-sync',
  summary: 'Report bucket CORS drift; with --apply, write the policy and verify the readback',
  input: z.strictObject({
    target: targetSchema,
    scope: z.enum(['private', 'public']).describe('Workshop bucket whose CORS policy is synchronized'),
    apply: switchFlag('Write the expected CORS policy'),
  }),
  mutating: true,
  runtime: { workspace: 'apps/workshop' },
  timeoutMs: 180_000,
});

export const storageLifecycleSyncContract = defineOperationContract({
  id: 'workshop.storage.lifecycle-sync',
  summary: 'Report Script Review 90-day artifact lifecycle drift; with --apply, write and verify the rules',
  input: z.strictObject({
    target: targetSchema,
    apply: switchFlag('Write the planned lifecycle rules'),
  }),
  mutating: true,
  // The lifecycle planner reads storage prefixes from @daoyuan/blob/workshop, a server-only module.
  runtime: { workspace: 'apps/workshop', conditions: ['react-server'] },
  timeoutMs: 120_000,
});
