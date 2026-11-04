import { defineOperation } from '../../kernel/operation';
import { wafApplyContract } from './contract';
import { syncRuleset } from './ruleset-sync';

export default defineOperation(wafApplyContract, (input, context) => syncRuleset({ ...input, check: false }, context));
