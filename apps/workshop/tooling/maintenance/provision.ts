import { safeFailureCode } from '@daoyuan/cli/failure';
import { blocked } from '@daoyuan/cli/operation';
import { targetEnvironmentFileName } from '@daoyuan/cli/target';
import type { RevalidationSmokeProvision } from '@daoyuan/app-manifest/provisions';

import {
  type WorkshopConsumerRevalidationSmokeInput,
  type WorkshopRevalidationSmokeCommand,
  prepareWorkshopRevalidationSmoke,
  runWorkshopConsumerRevalidationSmoke,
  workshopRevalidationSmokeCommand,
} from './consumer-revalidation-smoke';

/** Cloudflare input errors name variables or the input file, never values. */
const CLOUDFLARE_INPUT_FAILURE = /^(?:Invalid Cloudflare Workshop|Cloudflare deployment input)\b/u;

/** Queue API errors carry fixed messages; anything else is replaced by `fallback`. */
function messageOf(error: unknown, fallback: string): string {
  if (error instanceof Error && error.name === 'WorkshopCloudflareQueueApiError') return error.message;
  return safeFailureCode(error, CLOUDFLARE_INPUT_FAILURE, fallback);
}

/** The deployed Workshop cache revalidation smoke, for `verify smoke-revalidation`. */
export const workshopRevalidationSmoke = {
  command: workshopRevalidationSmokeCommand,
  async prepare(command, context) {
    try {
      return await prepareWorkshopRevalidationSmoke(command, context.workspaceRoot, context.environment);
    } catch (error) {
      throw blocked(messageOf(error, `Workshop ${command.target} Cloudflare Queue trigger could not be prepared`), {
        missing: [targetEnvironmentFileName('apps/workshop', 'cloudflare', command.target)],
      });
    }
  },
  run: runWorkshopConsumerRevalidationSmoke,
} satisfies RevalidationSmokeProvision<WorkshopRevalidationSmokeCommand, WorkshopConsumerRevalidationSmokeInput>;
