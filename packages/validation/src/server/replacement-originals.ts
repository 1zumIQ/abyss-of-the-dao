import 'server-only';

import { portStep } from '@daoyuan/effect-kit/ports';
import type { WorkshopReplacementOriginal, WorkshopReplacementOriginalRequest } from '@daoyuan/rules/submission/replacements';
import { deepFreeze } from '@daoyuan/schema/deep-freeze';
import * as Effect from 'effect/Effect';

/** Concurrent reads of the originals that replacements patch. */
const REPLACEMENT_ORIGINAL_READ_CONCURRENCY = 4;

/**
 * Reads the exact original one replacement patches: registered card source
 * for `daoyuan.core`, verified release content for a package. It answers
 * `{ unavailable }` for an original it can never supply; a thrown error is
 * transient and retries the run.
 */
export type ValidationReplacementOriginalReader = (
  request: WorkshopReplacementOriginalRequest,
) => Promise<WorkshopReplacementOriginal>;

/** Reads the originals that prepared replacements ask for, each once and frozen. */
export function readReplacementOriginals(
  requests: readonly WorkshopReplacementOriginalRequest[],
  read: ValidationReplacementOriginalReader,
) {
  return Effect.forEach(
    requests,
    (request) => portStep(() => read(request)).pipe(
      Effect.map((original) => [request, deepFreeze(original)] as const),
    ),
    { concurrency: REPLACEMENT_ORIGINAL_READ_CONCURRENCY },
  );
}
