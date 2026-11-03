import { defineOperationContract, switchFlag } from '@daoyuan/cli/operation';
import { targetSchema } from '@daoyuan/cli/target';
import { z } from 'zod';

/** Wiki Worker delivery; contracts only, so `--help` loads no build code. */
const runtime = { workspace: 'apps/wiki' } as const;
const app = z.literal('wiki').describe('App whose Worker is addressed');

export const wikiDeployCheckContract = defineOperationContract({
  id: 'wiki.deploy.check',
  summary: 'Build the Wiki Worker bundle and dry-run its version upload',
  input: z.strictObject({ target: targetSchema, app }),
  mutating: false,
  runtime,
  timeoutMs: 1_800_000,
});

export const wikiDeployRollbackContract = defineOperationContract({
  id: 'wiki.deploy.rollback',
  summary: 'Report the Wiki Worker rollback; with --apply, roll back to the version',
  input: z.strictObject({
    target: targetSchema,
    app,
    version: z.uuid().describe('Previously deployed Worker version UUID'),
    apply: switchFlag('Roll the Worker back to the version'),
  }),
  mutating: true,
  runtime,
  timeoutMs: 600_000,
});
