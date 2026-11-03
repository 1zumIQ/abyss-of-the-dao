import { defineOperationContract, switchFlag } from '@daoyuan/cli/operation';
import { targetSchema } from '@daoyuan/cli/target';
import { z } from 'zod';

/** Response Store retention; contracts only, so `--help` loads no Cloudflare client. */
const runtime = { workspace: 'tooling/response-store' } as const;
const repositoryPath = z.string().min(1);

export const responseStorePreviewContract = defineOperationContract({
  id: 'response-store.storage.preview',
  summary: 'Classify Response Store version prefixes and write a retirement plan (read-only)',
  input: z.strictObject({
    app: z.enum(['wiki', 'workshop']).describe('App whose Response Store bucket is inventoried'),
    target: targetSchema,
    plan: repositoryPath.optional()
      .describe('Plan file to create, relative to the repository root (default: the run directory)'),
    retain: z.array(z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u))
      .optional()
      .describe('Worker version IDs to protect in addition to the rollback window'),
    maxPages: z.string().regex(/^[1-9]\d{0,3}$/u).optional()
      .describe('Listing pages read per version prefix (default 10)'),
  }),
  mutating: false,
  runtime,
  timeoutMs: 600_000,
});

export const responseStoreApplyContract = defineOperationContract({
  id: 'response-store.storage.apply',
  summary: 'Re-check a retirement plan; with --apply, delete the still-retired prefixes and write a receipt',
  input: z.strictObject({
    plan: repositoryPath.describe('Plan file written by preview, relative to the repository root'),
    receipt: repositoryPath.optional()
      .describe('Receipt file to create, relative to the repository root (default: the run directory)'),
    apply: switchFlag('Delete the planned prefixes'),
  }),
  mutating: true,
  runtime,
  timeoutMs: 1_800_000,
});
