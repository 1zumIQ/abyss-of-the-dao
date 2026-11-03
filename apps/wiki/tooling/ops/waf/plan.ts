import { defineOperation } from '@daoyuan/cli/operation';

import { wikiWafPlanContract } from './contract';
import { syncWikiWafScope } from './sync';

export default defineOperation(wikiWafPlanContract, (input, context) => (
  syncWikiWafScope({ ...input, apply: false }, context)
));
