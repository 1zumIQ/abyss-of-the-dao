import { defineOperation } from '@daoyuan/cli/operation';

import { workshopWafPlanContract } from '@daoyuan/ops-cli/contracts/waf';
import { syncWorkshopWafScope } from './sync';

export default defineOperation(workshopWafPlanContract, (input, context) => (
  syncWorkshopWafScope({ ...input, apply: false }, context)
));
