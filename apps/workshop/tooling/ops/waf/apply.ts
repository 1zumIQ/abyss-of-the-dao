import { defineOperation } from '@daoyuan/cli/operation';

import { workshopWafApplyContract } from './contract';
import { syncWorkshopWafScope } from './sync';

export default defineOperation(workshopWafApplyContract, (input, context) => (
  syncWorkshopWafScope({ ...input, check: false }, context)
));
