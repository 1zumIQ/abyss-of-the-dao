import { defineOperationContract, switchFlag } from '@daoyuan/cli/operation';
import { targetSchema, zoneIdSchema as zoneId } from '@daoyuan/cli/target';
import { z } from 'zod';

import { implementedBy } from '../owners';

/** WAF scopes on the shared Cloudflare zone; Wiki owns site and applause, Workshop owns artifact. */
const wikiScope = z.enum(['site', 'applause']).describe('WAF rule surface');
const workshopScope = z.literal('artifact').describe('WAF rule surface');
const check = switchFlag('Fail when the zone has drifted');
const apply = switchFlag('Write the planned changes');

export const wikiWafPlanContract = defineOperationContract({
  id: 'wiki.waf.plan',
  summary: 'Plan Wiki WAF rule changes against the repository contract',
  input: z.strictObject({ scope: wikiScope, zoneId, check }),
  mutating: false,
  runtime: implementedBy('wiki', ['waf', 'plan']),
  timeoutMs: 120_000,
});

export const wikiWafApplyContract = defineOperationContract({
  id: 'wiki.waf.apply',
  summary: 'Synchronize Wiki WAF rules and verify the readback',
  input: z.strictObject({ scope: wikiScope, zoneId, apply }),
  mutating: true,
  runtime: implementedBy('wiki', ['waf', 'apply']),
  timeoutMs: 300_000,
});

export const workshopWafPlanContract = defineOperationContract({
  id: 'workshop.waf.plan',
  summary: 'Plan Workshop artifact WAF rule changes against the repository contract',
  input: z.strictObject({ scope: workshopScope, zoneId, check }),
  mutating: false,
  runtime: implementedBy('workshop', ['waf', 'plan']),
  timeoutMs: 120_000,
});

export const workshopWafApplyContract = defineOperationContract({
  id: 'workshop.waf.apply',
  summary: 'Synchronize Workshop artifact WAF rules and verify the readback',
  input: z.strictObject({ scope: workshopScope, zoneId, apply }),
  mutating: true,
  runtime: implementedBy('workshop', ['waf', 'apply']),
  timeoutMs: 300_000,
});

export const workshopWafEmergencyContract = defineOperationContract({
  id: 'workshop.waf.emergency',
  summary: "Toggle the target's artifact emergency stop rule",
  input: z.strictObject({
    target: targetSchema,
    scope: workshopScope,
    state: z.enum(['on', 'off']).describe('Requested emergency stop state'),
    zoneId,
    apply: switchFlag('Write the requested state'),
  }),
  mutating: true,
  runtime: implementedBy('workshop', ['waf', 'emergency']),
  timeoutMs: 120_000,
});
