import { blocked, defineOperation, failed } from '@daoyuan/cli/operation';

import {
  prepareWorkshopRevalidationSmoke,
  runWorkshopConsumerRevalidationSmoke,
  workshopRevalidationSmokeCommand,
} from '../../maintenance/consumer-revalidation-smoke';
import { workshopVerifySmokeRevalidationContract } from './contract';

/**
 * Cloudflare input errors name variables or the input file and Queue API
 * errors carry fixed codes, never values; anything else is replaced by `fallback`.
 */
function messageOf(error: unknown, fallback: string): string {
  if (!(error instanceof Error)) return fallback;
  return error.name === 'WorkshopCloudflareQueueApiError'
    || /^(?:Invalid Cloudflare Workshop|Cloudflare deployment input)\b/u.test(error.message)
    ? error.message
    : fallback;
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
        missing: [`apps/workshop/.env.cloudflare.${command.target}`],
      });
    }
  });
  const results = await context.steps.run('probe-revalidation', () => runWorkshopConsumerRevalidationSmoke(smoke));
  return {
    status: 'passed',
    data: { target: command.target, trigger: command.message.kind, ...results },
  };
});
