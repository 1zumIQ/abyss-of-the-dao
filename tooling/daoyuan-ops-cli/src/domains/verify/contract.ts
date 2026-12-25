import { targetSchema } from '@daoyuan/cli/target';
import * as z from 'zod';

import { switchFlag } from '@daoyuan/cli/operation';

import { defineOperationContract, eachWorker, inCli, inProvision } from '../../kernel/operation';
import { candidateCommitSchema } from '../deploy/contract';
import { acceptanceIdSchema } from '../acceptance/store';
import { SUITE_NAMES } from '../acceptance/suites';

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
    warmSha256: z.string().optional().describe('SHA-256 another deployment cached for the image; the first GET must HIT with it'),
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

export const verifySuiteContract = defineOperationContract({
  id: 'verify.suite',
  summary: 'Plan one acceptance suite from existing commands and tests; with --apply, run its remaining checks and record them',
  input: z.strictObject({
    acceptance: acceptanceIdSchema.describe('Acceptance record (daoyuan acceptance start) that names the candidate and target'),
    suite: z.enum(SUITE_NAMES as [string, ...string[]]).describe('Suite to run'),
    target: targetSchema,
    candidate: candidateCommitSchema.describe('Candidate commit; must match the acceptance record'),
    draft: z.uuidv7().optional().describe('creator-publication: Workshop draft ID'),
    entryId: z.string().min(1).optional().describe('creator-publication: platform Regex entry ID'),
    fixture: z.string().min(1).optional().describe('tavern-native: fixture.json of the isolated Tavern'),
    expectInstance: z.uuid().optional().describe('tavern-native: fixture instance ID the journey continues'),
    installFixture: z.string().min(1).optional().describe('tavern-native: signed creator install fixture JSON'),
    rerun: z.array(z.string().min(1)).optional().describe('Rerun these checks although they passed (repeatable)'),
    apply: switchFlag('Run the operations and tests, including remote writes such as an applied creator release'),
  }),
  mutating: true,
  runsIn: inCli(),
  timeoutMs: 4 * 3_600_000,
});
