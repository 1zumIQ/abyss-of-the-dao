import { defineOperation } from '@daoyuan/cli/operation';

import { wikiWafPlanContract } from '@daoyuan/ops-cli/contracts/waf';
import { syncWikiWafScope } from './sync';

export default defineOperation(wikiWafPlanContract, (input, context) => (
  syncWikiWafScope({ ...input, apply: false }, context)
));
