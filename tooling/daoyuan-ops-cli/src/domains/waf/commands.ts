import type { CommandDefinition } from '../../kernel/registry';
import { command } from '../../kernel/registry';
import { wafApplyContract, wafEmergencyContract, wafPlanContract } from './contract';

export const wafCommands: readonly CommandDefinition[] = [
  command(['waf', 'plan'], wafPlanContract),
  command(['waf', 'apply'], wafApplyContract),
  command(['waf', 'emergency'], wafEmergencyContract),
];
