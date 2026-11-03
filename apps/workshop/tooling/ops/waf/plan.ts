import { defineOperation } from '@daoyuan/cli/operation';

import { workshopWafPlanContract } from './contract';
import { syncWorkshopWafScope } from './sync';

export default defineOperation(workshopWafPlanContract, (input, context) => (
  syncWorkshopWafScope({ ...input, apply: false }, context)
));
