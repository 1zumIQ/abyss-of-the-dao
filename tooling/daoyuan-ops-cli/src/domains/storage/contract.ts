import { defineOperationContract, switchFlag } from '@daoyuan/cli/operation';
import { targetSchema } from '@daoyuan/cli/target';
import { z } from 'zod';

import { implementedBy } from '../owners';

/** R2 bucket policies and Response Store retention; contracts only, so `--help` loads no storage code. */
const repositoryPath = z.string().min(1);

export const storageCorsSyncContract = defineOperationContract({
  id: 'workshop.storage.cors.sync',
  summary: 'Report bucket CORS drift; with --apply, write the policy and verify the readback',
  input: z.strictObject({
    target: targetSchema,
    scope: z.enum(['private', 'public']).describe('Workshop bucket whose CORS policy is synchronized'),
    apply: switchFlag('Write the expected CORS policy'),
  }),
  mutating: true,
  runtime: implementedBy('workshop', ['storage', 'cors', 'sync']),
  timeoutMs: 180_000,
});

export const storageLifecycleSyncContract = defineOperationContract({
  id: 'workshop.storage.lifecycle.sync',
  summary: 'Report Script Review 90-day artifact lifecycle drift; with --apply, write and verify the rules',
  input: z.strictObject({
    target: targetSchema,
    apply: switchFlag('Write the planned lifecycle rules'),
  }),
  mutating: true,
  // The lifecycle planner reads storage prefixes from @daoyuan/blob/workshop, a server-only module.
  runtime: implementedBy('workshop', ['storage', 'lifecycle', 'sync'], { conditions: ['react-server'] }),
  timeoutMs: 120_000,
});

export const storageReviewSdkPublishContract = defineOperationContract({
  id: 'workshop.storage.review-sdk.publish',
  summary: 'Plan, or with --apply upload, one Script Review SDK commit to the private bucket',
  input: z.strictObject({
    target: targetSchema,
    commit: z.string().regex(/^[0-9a-f]{7,40}$/u).describe('SDK commit on its main branch'),
    apply: switchFlag('Upload the archive, trusted files and manifest'),
  }),
  mutating: true,
  // The reference prefix comes from @daoyuan/blob/workshop, a server-only module.
  runtime: implementedBy('workshop', ['storage', 'review-sdk', 'publish'], { conditions: ['react-server'] }),
  timeoutMs: 600_000,
});

export const responseStorePreviewContract = defineOperationContract({
  id: 'response-store.storage.response-store.preview',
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
  runtime: implementedBy('response-store', ['storage', 'response-store', 'preview']),
  timeoutMs: 600_000,
});

export const responseStoreApplyContract = defineOperationContract({
  id: 'response-store.storage.response-store.apply',
  summary: 'Re-check a retirement plan; with --apply, delete the still-retired prefixes and write a receipt',
  input: z.strictObject({
    plan: repositoryPath.describe('Plan file written by preview, relative to the repository root'),
    receipt: repositoryPath.optional()
      .describe('Receipt file to create, relative to the repository root (default: the run directory)'),
    apply: switchFlag('Delete the planned prefixes'),
  }),
  mutating: true,
  runtime: implementedBy('response-store', ['storage', 'response-store', 'apply']),
  timeoutMs: 1_800_000,
});
