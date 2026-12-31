'use client';

import * as Effect from 'effect/Effect';

import { importClientModule } from '@daoyuan/monitoring/client-module';
import { reportWorkshopClientFailure } from '@daoyuan/workshop-observability/browser-reporter';

/** Report a failed dialog import once. The host owns the visible failure and retry. */
export function releaseDialog<Module>(
  operation: 'read_release_content' | 'read_entry_preview',
  load: () => Promise<Module>,
) {
  return importClientModule('registry_release_dialog', load).pipe(
    Effect.tapError((error) => Effect.sync(() => {
      reportWorkshopClientFailure(error, { subsystem: 'registry', operation });
    })),
  );
}
