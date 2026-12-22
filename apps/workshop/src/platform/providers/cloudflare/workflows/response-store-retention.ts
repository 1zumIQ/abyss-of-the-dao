import 'server-only';

import type { WorkflowEvent, WorkflowStep } from 'cloudflare:workers';
import * as Effect from 'effect/Effect';
import { ResponseStoreRetentionWorkflow } from '@daoyuan/cache/response-store-retention';
import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';
import { isWorkshopZoneEnabled } from '@daoyuan/schema/workshop-runtime-environment';

/**
 * Workshop's Response Store retention. Like every Workshop entry point it
 * fails closed unless `DAOYUAN_WORKSHOP_ZONE_ENABLED` is exactly `true`: a
 * disabled Workshop reads no reader secret, deletes no R2 bodies and retires
 * no metadata.
 */
export class WorkshopResponseStoreRetentionWorkflow extends ResponseStoreRetentionWorkflow {
  override run(event: WorkflowEvent<unknown>, step: WorkflowStep) {
    const retain = () => super.run(event, step);
    const enabled = isWorkshopZoneEnabled(this.env as Readonly<{ DAOYUAN_WORKSHOP_ZONE_ENABLED?: string }>);
    return runPromise(Effect.gen(function* () {
      if (!enabled) return yield* Effect.fail(new Error('Workshop is disabled'));
      return yield* portStep(retain);
    }));
  }
}
