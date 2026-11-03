import { defineOperation } from '../../kernel/operation';
import { wafPlanContract } from './contract';
import { syncRuleset } from './ruleset-sync';

export default defineOperation(wafPlanContract, (input, context) => syncRuleset({ ...input, apply: false }, context));
