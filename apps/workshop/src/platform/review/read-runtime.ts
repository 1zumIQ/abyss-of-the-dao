import 'server-only';


import * as Effect from 'effect/Effect';

import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';

import { createDrizzleWorkshopReviewReadOperations } from '@daoyuan/review/server/read-operations';
import { workshopValidationCatalog } from '@/platform/validation/catalog';
import { workshopSubmissionReplacementOriginals } from '@/platform/replacements/runtime';

export const workshopReviewReadOperations = createDrizzleWorkshopReviewReadOperations({
  catalog: workshopValidationCatalog,
  replacementOriginals: workshopSubmissionReplacementOriginals,
  // Only raw entry reads need Blob; keep DB-only reads outside its static closure.
  entryContent: (packageRecordId) => runPromise(Effect.all([
    portStep(() => import('@daoyuan/assets/server/entry-content-read-operations')),
    portStep(() => import('#workshop/provider/blob-read')),
  ], { concurrency: 'unbounded' }).pipe(
    Effect.map(([{ createEntryContentResolver }, { createWorkshopBlobReadPlatform }]) => createEntryContentResolver({
      privateStore: createWorkshopBlobReadPlatform().privateStore,
      packageRecordId,
    })),
  )),
});
