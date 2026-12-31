import { switchFlag } from '@daoyuan/cli/operation';
import { targetSchema } from '@daoyuan/cli/target';
import * as z from 'zod';

import { defineOperationContract, eachWorker } from '../../kernel/operation';

/**
 * Worker delivery over every App that declares a Worker; contracts only, so
 * `--help` loads no build code. Keep the names in step with the declarations.
 */
const worker = z.enum(['check-ip', 'notifications', 'og', 'wiki', 'workshop']);

/** The commit a deployment is accepted for; acceptance records and suites pass it on to `deploy wait`. */
export const candidateCommitSchema = z.string().regex(/^[0-9a-f]{7,40}$/iu);

export const DEPLOY_WAIT_MAX_SECONDS = 3_300;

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

export const deployStatusContract = defineOperationContract({
  id: 'deploy.status',
  summary: 'Read each declared Worker\'s active deployment: versions, traffic split and the build/commit behind each version',
  input: z.strictObject({
    target: targetSchema,
    worker: worker.optional().describe('Worker to read (default: every Worker in the target)'),
  }),
  mutating: false,
  runsIn: eachWorker(),
  timeoutMs: 120_000,
});

export const deployWaitContract = defineOperationContract({
  id: 'deploy.wait',
  summary: 'Wait until versions built from a commit serve the required traffic share of each declared Worker, or it already serves the commit\'s watched sources (read-only)',
  input: z.strictObject({
    target: targetSchema,
    worker: worker.optional().describe('Worker to wait for (default: every Worker in the target)'),
    commit: candidateCommitSchema.describe('Candidate commit SHA (at least 7 hex digits)'),
    traffic: z.string().regex(/^(?:100|[1-9]?\d)$/u).default('100').describe('Percentage of traffic the candidate must serve'),
    timeout: z.string().regex(/^\d{1,4}$/u).default('600').describe(`Seconds to wait per Worker (at most ${DEPLOY_WAIT_MAX_SECONDS})`),
    interval: z.string().regex(/^\d{1,3}$/u).default('15').describe('Seconds between observations'),
  }),
  mutating: false,
  runsIn: eachWorker(),
  timeoutMs: 3_600_000,
});
