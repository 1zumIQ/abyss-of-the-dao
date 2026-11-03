import { defineOperation } from '@daoyuan/cli/operation';

import { wikiWafApplyContract } from '@daoyuan/ops-cli/contracts/waf';
import { syncWikiWafScope } from './sync';

export default defineOperation(wikiWafApplyContract, (input, context) => (
  syncWikiWafScope({ ...input, check: false }, context)
));
