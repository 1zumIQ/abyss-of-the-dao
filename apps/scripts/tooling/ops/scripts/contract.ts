import { defineOperationContract, switchFlag } from '@daoyuan/cli/operation';
import { z } from 'zod';

/** Scripts CDN operations; contracts only, so `--help` loads no build or provider code. */
const runtime = { workspace: 'apps/scripts' } as const;
const channel = z.enum(['preview', 'prod']).describe('Scripts release channel');

export const scriptsBuildContract = defineOperationContract({
  id: 'scripts.scripts.build',
  summary: 'Build script assets for a channel into apps/scripts/public/scripts (local only)',
  input: z.strictObject({ channel }),
  mutating: false,
  runtime,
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
  runtime,
  timeoutMs: 1_800_000,
});

export const scriptsSyncRulesContract = defineOperationContract({
  id: 'scripts.scripts.sync-rules',
  summary: 'Plan Scripts CDN Cache Rules; --check fails on drift, --apply synchronizes and verifies',
  input: z.strictObject({
    zoneId: z.string().min(1).optional().describe('Cloudflare zone ID (default CLOUDFLARE_ZONE_ID)'),
    check: switchFlag('Fail when the zone has drifted'),
    apply: switchFlag('Write the planned rule changes'),
  }),
  mutating: true,
  runtime,
  timeoutMs: 120_000,
});
