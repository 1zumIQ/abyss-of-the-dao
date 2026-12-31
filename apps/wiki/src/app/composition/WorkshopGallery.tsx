import 'server-only';

import type { ReactNode } from 'react';
import { GalleryClient } from '@/features/gallery/GalleryClient';
import { loadWorkshopGalleryData } from '@/features/gallery/gallery-data';
import { loadWorkshopListSearchSession } from '@/platform/catalog';
import { CatalogSearchSessionProvider } from '@/shared/search/CatalogSearchSessionProvider';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

/**
 * The gallery of every public Workshop character: the version gallery's page
 * over the catalog's character index and its Workshop search, which a
 * catalog may publish without.
 */
export function WorkshopGallery({ children }: { children?: ReactNode }) {
  return runPromise(Effect.gen(function* () {
    const [data, searchSession] = yield* Effect.all([
      portStep(() => loadWorkshopGalleryData()),
      portStep(() => loadWorkshopListSearchSession('characters')),
    ], { concurrency: 'unbounded' });

    return (
      <CatalogSearchSessionProvider session={searchSession}>
        <GalleryClient initialData={data}>{children}</GalleryClient>
      </CatalogSearchSessionProvider>
    );
  }));
}
