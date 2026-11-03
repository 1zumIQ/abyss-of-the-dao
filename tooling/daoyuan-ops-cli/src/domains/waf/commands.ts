import type { CommandDefinition } from '../../kernel/registry';
import { selectorCommand } from '../../kernel/registry';
import {
  wikiWafApplyContract,
  wikiWafPlanContract,
  workshopWafApplyContract,
  workshopWafEmergencyContract,
  workshopWafPlanContract,
} from '@daoyuan/ops-cli/contracts/waf';

export const wafCommands: readonly CommandDefinition[] = [
  selectorCommand(['waf', 'plan'], 'scope', 'Plan WAF rule changes; --check fails on drift', [
    wikiWafPlanContract,
    workshopWafPlanContract,
  ]),
  selectorCommand(['waf', 'apply'], 'scope', 'Synchronize WAF rules and verify the readback', [
    wikiWafApplyContract,
    workshopWafApplyContract,
  ]),
  selectorCommand(['waf', 'emergency'], 'scope', 'Toggle an environment emergency stop rule', [
    workshopWafEmergencyContract,
  ]),
];
