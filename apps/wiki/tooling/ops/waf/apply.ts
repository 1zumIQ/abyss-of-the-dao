import { defineOperation } from '@daoyuan/cli/operation';

import { wikiWafApplyContract } from './contract';
import { syncWikiWafScope } from './sync';

export default defineOperation(wikiWafApplyContract, (input, context) => (
  syncWikiWafScope({ ...input, check: false }, context)
));
