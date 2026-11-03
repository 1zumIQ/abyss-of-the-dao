import { safeFailureCode } from '@daoyuan/cli/failure';
import { blocked, defineOperation, failed } from '@daoyuan/cli/operation';
import { targetEnvironmentFileName } from '@daoyuan/cli/target';
import { workshopVerifySmokeRevalidationContract } from '@daoyuan/ops-cli/contracts/verify';

import {
  prepareWorkshopRevalidationSmoke,
  runWorkshopConsumerRevalidationSmoke,
  workshopRevalidationSmokeCommand,
} from '../../maintenance/consumer-revalidation-smoke';

/** Cloudflare input errors name variables or the input file, never values. */
const CLOUDFLARE_INPUT_FAILURE = /^(?:Invalid Cloudflare Workshop|Cloudflare deployment input)\b/u;

/** Queue API errors carry fixed messages; anything else is replaced by `fallback`. */
function messageOf(error: unknown, fallback: string): string {
  if (error instanceof Error && error.name === 'WorkshopCloudflareQueueApiError') return error.message;
  return safeFailureCode(error, CLOUDFLARE_INPUT_FAILURE, fallback);
}

export default defineOperation(workshopVerifySmokeRevalidationContract, async (input, context) => {
  const command = await context.steps.run('validate-input', async () => {
    try {
      return workshopRevalidationSmokeCommand(input);
    } catch (error) {
      throw failed(error instanceof Error ? error.message : 'Invalid revalidation smoke input');
    }
  });
  const smoke = await context.steps.run('prepare-trigger', async () => {
    try {
      return await prepareWorkshopRevalidationSmoke(command, context.workspaceRoot, context.environment);
    } catch (error) {
      throw blocked(messageOf(error, `Workshop ${command.target} Cloudflare Queue trigger could not be prepared`), {
        missing: [targetEnvironmentFileName('apps/workshop', 'cloudflare', command.target)],
      });
    }
  });
  const results = await context.steps.run('probe-revalidation', () => runWorkshopConsumerRevalidationSmoke(smoke));
  return {
    status: 'passed',
    data: { target: command.target, trigger: command.message.kind, ...results },
  };
});
