import { defineOperationContract, switchFlag } from '@daoyuan/cli/operation';
import { zoneIdSchema } from '@daoyuan/cli/target';
import { z } from 'zod';

import { implementedBy } from '../owners';

/** Scripts CDN operations; contracts only, so `--help` loads no build or provider code. */
const channel = z.enum(['preview', 'prod']).describe('Scripts release channel');

export const scriptsBuildContract = defineOperationContract({
  id: 'scripts.scripts.build',
  summary: 'Build script assets for a channel into apps/scripts/public/scripts (local only)',
  input: z.strictObject({ channel }),
  mutating: false,
  runtime: implementedBy('scripts', ['scripts', 'build']),
  timeoutMs: 600_000,
});

export const scriptsReleaseContract = defineOperationContract({
  id: 'scripts.scripts.release',
  summary: 'Plan, or with --apply build and publish, one immutable Scripts CDN release',
  input: z.strictObject({
    channel,
    appOrigin: z.string().min(1).optional()
      .describe('Workshop app origin embedded in the bundles (required for preview; prod defaults to the Production site)'),
    apply: switchFlag('Build, upload source maps and publish to the CDN bucket'),
  }),
  mutating: true,
  runtime: implementedBy('scripts', ['scripts', 'release']),
  timeoutMs: 1_800_000,
});

export const scriptsSyncRulesContract = defineOperationContract({
  id: 'scripts.scripts.sync-rules',
  summary: 'Plan Scripts CDN Cache Rules; --check fails on drift, --apply synchronizes and verifies',
  input: z.strictObject({
    zoneId: zoneIdSchema,
    check: switchFlag('Fail when the zone has drifted'),
    apply: switchFlag('Write the planned rule changes'),
  }).superRefine((input, context) => {
    if (input.check && input.apply) {
      context.addIssue({ code: 'custom', path: ['check'], message: 'Pass either --check or --apply, not both' });
    }
  }),
  mutating: true,
  runtime: implementedBy('scripts', ['scripts', 'sync-rules']),
  timeoutMs: 120_000,
});
