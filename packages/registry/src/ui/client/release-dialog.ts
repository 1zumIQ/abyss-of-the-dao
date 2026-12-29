'use client';

import * as Effect from 'effect/Effect';

import { importClientModule } from '@daoyuan/monitoring/client-module';
import { reportWorkshopClientFailure } from '@daoyuan/workshop-observability/browser-reporter';

/** Each host reads the dialog code alongside its data and owns the combined failure and retry. */
export function releaseDialog<Module>(
  operation: 'query_release_document' | 'read_entry_preview',
  load: () => Promise<Module>,
) {
  return importClientModule('registry_release_dialog', load).pipe(
    Effect.tapError((error) => Effect.sync(() => {
      reportWorkshopClientFailure(error, { subsystem: 'registry', operation });
    })),
  );
}
