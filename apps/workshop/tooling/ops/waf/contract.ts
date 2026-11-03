import { defineOperationContract, switchFlag } from '@daoyuan/cli/operation';
import { targetSchema } from '@daoyuan/cli/target';
import { z } from 'zod';

/** Workshop-owned WAF scopes on the shared Cloudflare zone. */
const runtime = { workspace: 'apps/workshop' } as const;
const scope = z.literal('artifact').describe('WAF rule surface');
const zoneId = z.string().min(1).optional().describe('Cloudflare zone ID (default CLOUDFLARE_ZONE_ID)');

export const workshopWafPlanContract = defineOperationContract({
  id: 'workshop.waf.plan',
  summary: 'Plan Workshop artifact WAF rule changes against the repository contract',
  input: z.strictObject({ scope, zoneId, check: switchFlag('Fail when the zone has drifted') }),
  mutating: false,
  runtime,
  timeoutMs: 120_000,
});

export const workshopWafApplyContract = defineOperationContract({
  id: 'workshop.waf.apply',
  summary: 'Synchronize Workshop artifact WAF rules and verify the readback',
  input: z.strictObject({ scope, zoneId, apply: switchFlag('Write the planned changes') }),
  mutating: true,
  runtime,
  timeoutMs: 300_000,
});

export const workshopWafEmergencyContract = defineOperationContract({
  id: 'workshop.waf.emergency',
  summary: "Toggle the target's artifact emergency stop rule",
  input: z.strictObject({
    target: targetSchema,
    scope,
    state: z.enum(['on', 'off']).describe('Requested emergency stop state'),
    zoneId,
    apply: switchFlag('Write the requested state'),
  }),
  mutating: true,
  runtime,
  timeoutMs: 120_000,
});
