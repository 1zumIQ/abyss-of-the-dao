import { defineOperation } from '@daoyuan/cli/operation';

import { workshopWafApplyContract } from '@daoyuan/ops-cli/contracts/waf';
import { syncWorkshopWafScope } from './sync';

export default defineOperation(workshopWafApplyContract, (input, context) => (
  syncWorkshopWafScope({ ...input, check: false }, context)
));
