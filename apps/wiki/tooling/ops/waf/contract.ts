import { defineOperationContract, switchFlag } from '@daoyuan/cli/operation';
import { z } from 'zod';

/** Wiki-owned WAF scopes on the shared Cloudflare zone. */
const runtime = { workspace: 'apps/wiki' } as const;
const scope = z.enum(['site', 'applause']).describe('WAF rule surface');
const zoneId = z.string().min(1).optional().describe('Cloudflare zone ID (default CLOUDFLARE_ZONE_ID)');

export const wikiWafPlanContract = defineOperationContract({
  id: 'wiki.waf.plan',
  summary: 'Plan Wiki WAF rule changes against the repository contract',
  input: z.strictObject({ scope, zoneId, check: switchFlag('Fail when the zone has drifted') }),
  mutating: false,
  runtime,
  timeoutMs: 120_000,
});

export const wikiWafApplyContract = defineOperationContract({
  id: 'wiki.waf.apply',
  summary: 'Synchronize Wiki WAF rules and verify the readback',
  input: z.strictObject({ scope, zoneId, apply: switchFlag('Write the planned changes') }),
  mutating: true,
  runtime,
  timeoutMs: 300_000,
});
