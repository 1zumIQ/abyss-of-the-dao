import { defineOperationContract } from '@daoyuan/cli/operation';
import { targetSchema } from '@daoyuan/cli/target';
import { z } from 'zod';

/** Workshop post-deploy verification; contracts only, so `--help` loads no Workshop code. */
const runtime = { workspace: 'apps/workshop' } as const;

export const workshopVerifySmokeRevalidationContract = defineOperationContract({
  id: 'workshop.verify.smoke-revalidation',
  summary: 'Publish one Registry Queue trigger and prove HTML and RSC caches move HIT -> cold -> HIT',
  input: z.strictObject({
    target: targetSchema,
    request: z.string().optional().describe('Committed Registry request ID (UUIDv7) for a scoped run; requires --page and --control'),
    page: z.string().optional().describe('Public Workshop page the scoped trigger must invalidate'),
    control: z.string().optional().describe('Public Workshop page the scoped trigger must leave cached'),
  }),
  // Publishes an idempotent cache refresh trigger only; no data changes.
  mutating: false,
  runtime,
  timeoutMs: 900_000,
});
