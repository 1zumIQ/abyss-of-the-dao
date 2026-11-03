import { defineOperation } from '@daoyuan/cli/operation';
import { workshopWafEmergencyContract } from '@daoyuan/ops-cli/contracts/waf';

import { setWorkshopArtifactCloudflareEmergency } from '../../firewall/set-artifact-emergency';
import { workshopWafDependencies } from './sync';

export default defineOperation(workshopWafEmergencyContract, async (input, context) => {
  const dependencies = workshopWafDependencies(input.zoneId, context);
  const summary = await context.steps.run(input.apply ? 'apply-emergency-state' : 'plan-emergency-state', () => (
    setWorkshopArtifactCloudflareEmergency(
      { environment: input.target, active: input.state === 'on', apply: input.apply },
      dependencies,
    )
  ));
  return { status: 'passed', data: { target: input.target, ...summary, applied: summary.changed } };
});
