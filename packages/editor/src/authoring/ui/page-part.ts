'use client';
import * as Effect from 'effect/Effect';

import { importClientModule } from '@daoyuan/monitoring/client-module';
import { reportWorkshopClientFailure } from '@daoyuan/workshop-observability/browser-reporter';

/**
 * Loads a part of the page when the author first needs it. The caller shows a
 * failure and lets the author ask again: a chunk that did not arrive must not
 * take the page, and what was typed on it, to the route's error screen.
 */
export function loadPagePart<Part>(component: string, load: () => Promise<Part>) {
  return importClientModule(component, load).pipe(Effect.tapError((error) => Effect.sync(() => {
    reportWorkshopClientFailure(error, { subsystem: 'authoring', operation: 'load_page_part' });
  })));
}
