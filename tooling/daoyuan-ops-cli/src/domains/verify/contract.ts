import { targetSchema } from '@daoyuan/cli/target';
import { z } from 'zod';

import { defineOperationContract, eachWorker, inCli, inProvision } from '../../kernel/operation';

/** Local gates and deployed acceptance; contracts only, so `--help` loads no App code. */
export const verifyLocalContract = defineOperationContract({
  id: 'verify.local',
  summary: 'Run the full local pre-push verification gate (root pnpm verify:local)',
  input: z.strictObject({}),
  mutating: false,
  runsIn: inCli(),
  timeoutMs: 90 * 60_000,
});

export const verifyEnvContract = defineOperationContract({
  id: 'verify.env',
  summary: 'Validate each declared Worker runtime environment from its env files (names only, no values)',
  input: z.strictObject({
    // Workers that declare a runtime environment.
    worker: z.enum(['wiki']).optional().describe('Worker whose runtime environment is validated (default: every one that declares it)'),
  }),
  mutating: false,
  runsIn: eachWorker('runtimeEnvironment'),
  timeoutMs: 60_000,
});

export const verifyImageCacheContract = defineOperationContract({
  id: 'verify.image-cache',
  summary: 'Probe a deployed Wiki image URL for WebP delivery, edge cache HIT and private session responses',
  input: z.strictObject({
    origin: z.string().min(1).describe('HTTPS origin of the deployed Wiki'),
    imageUrl: z.string().min(1).describe('Existing canonical public image URL on that origin'),
  }),
  mutating: false,
  runsIn: inProvision('imageCache'),
  timeoutMs: 300_000,
});

export const verifySmokeRevalidationContract = defineOperationContract({
  id: 'verify.smoke-revalidation',
  summary: 'Publish one Registry Queue trigger and prove HTML and RSC caches move HIT -> cold -> HIT',
  input: z.strictObject({
    target: targetSchema,
    request: z.string().optional().describe('Committed Registry request ID (UUIDv7) for a scoped run; requires --page and --control'),
    page: z.string().optional().describe('Public Workshop page the scoped trigger must invalidate'),
    control: z.string().optional().describe('Public Workshop page the scoped trigger must leave cached'),
  }),
  // Publishes an idempotent cache refresh trigger only; no data changes.
  mutating: false,
  runsIn: inProvision('revalidationSmoke'),
  timeoutMs: 900_000,
});
