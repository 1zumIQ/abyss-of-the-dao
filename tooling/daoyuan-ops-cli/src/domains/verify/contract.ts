import { defineOperationContract } from '@daoyuan/cli/operation';
import { targetSchema } from '@daoyuan/cli/target';
import { z } from 'zod';

import { implementedBy } from '../owners';

/** Local gates and deployed acceptance; contracts only, so `--help` loads no App code. */
export const verifyLocalContract = defineOperationContract({
  id: 'cli.verify.local',
  summary: 'Run the full local pre-push verification gate (root pnpm verify:local)',
  input: z.strictObject({}),
  mutating: false,
  runtime: implementedBy('cli', ['verify', 'local']),
  timeoutMs: 90 * 60_000,
});

export const wikiVerifyEnvContract = defineOperationContract({
  id: 'wiki.verify.env',
  summary: 'Validate the Wiki runtime environment loaded from its env files (names only, no values)',
  input: z.strictObject({ app: z.literal('wiki').describe('App whose runtime environment is validated') }),
  mutating: false,
  runtime: implementedBy('wiki', ['verify', 'env']),
  timeoutMs: 60_000,
});

export const wikiVerifyImageCacheContract = defineOperationContract({
  id: 'wiki.verify.image-cache',
  summary: 'Probe a deployed Wiki image URL for WebP delivery, edge cache HIT and private session responses',
  input: z.strictObject({
    origin: z.string().min(1).describe('HTTPS origin of the deployed Wiki'),
    imageUrl: z.string().min(1).describe('Existing canonical public image URL on that origin'),
  }),
  mutating: false,
  runtime: implementedBy('wiki', ['verify', 'image-cache']),
  timeoutMs: 300_000,
});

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
  runtime: implementedBy('workshop', ['verify', 'smoke-revalidation']),
  timeoutMs: 900_000,
});
