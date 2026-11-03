import { defineOperationContract } from '@daoyuan/cli/operation';
import { z } from 'zod';

export const verifyLocalContract = defineOperationContract({
  id: 'cli.verify.local',
  summary: 'Run the full local pre-push verification gate (root pnpm verify:local)',
  input: z.strictObject({}),
  mutating: false,
  runtime: { workspace: 'tooling/daoyuan-ops-cli' },
  timeoutMs: 90 * 60_000,
});
