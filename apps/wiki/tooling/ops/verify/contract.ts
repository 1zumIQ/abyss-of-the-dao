import { defineOperationContract } from '@daoyuan/cli/operation';
import { z } from 'zod';

/** Wiki-owned verification; contracts only, so `--help` loads no Wiki code. */
const runtime = { workspace: 'apps/wiki' } as const;

export const wikiVerifyEnvContract = defineOperationContract({
  id: 'wiki.verify.env',
  summary: 'Validate the Wiki runtime environment loaded from its env files (names only, no values)',
  input: z.strictObject({ app: z.literal('wiki').describe('App whose runtime environment is validated') }),
  mutating: false,
  runtime,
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
  runtime,
  timeoutMs: 300_000,
});
