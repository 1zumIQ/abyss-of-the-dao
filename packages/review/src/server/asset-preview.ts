import 'server-only';


import { WorkshopReviewError } from '@daoyuan/review/domain';
import {
  matchesWorkshopBlobMetadata,
  readVerifiedWorkshopBlob,
  streamVerifiedBlob,
  type WorkshopBlobReadPlatformPort,
} from '@daoyuan/blob/workshop';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort, portStep } from '@daoyuan/effect-kit/ports';

import type { ReviewAssetPreviewPort } from './persistence';

function integrityFailure(message: string): WorkshopReviewError {
  return new WorkshopReviewError('REVIEW_DATA_INTEGRITY_FAILED', message);
}

/**
 * Opens only server-resolved immutable sources. Their image identity was
 * decoded with the Domain image schema when the frozen submission and its
 * storage rows were read. Provider metadata, byte length, and SHA-256 are
 * verified before any response stream is returned. Inherited public assets
 * intentionally use the same path instead of redirecting to an object whose
 * frozen content identity has not been proven in this request.
 */
export function createWorkshopReviewAssetPreviewPort(
  blobPlatform: WorkshopBlobReadPlatformPort,
): ReviewAssetPreviewPort {
  return Object.freeze({
    open(source, options) {
      return runPromise(Effect.gen(function* () {
        if (source.environment !== blobPlatform.environment) {
          throw new WorkshopReviewError(
            'REVIEW_DATA_INTEGRITY_FAILED',
            'The frozen Workshop review asset source is unavailable',
          );
        }
        const store = source.access === 'private'
          ? blobPlatform.privateStore
          : blobPlatform.publicStore;
        const blob = yield* portStep<Awaited<ReturnType<typeof store.get>>>(() => store.get(source.pathname, options));
        if (!blob) {
          throw new WorkshopReviewError(
            'REVIEW_INFRASTRUCTURE_FAILED',
            'The Workshop review asset bytes are unavailable',
          );
        }
        if (
          !matchesWorkshopBlobMetadata(blob.metadata, source)
          || (source.access === 'public' && (
            blob.metadata.url !== source.url
            || blob.metadata.downloadUrl !== source.downloadUrl
          ))
        ) {
          yield* awaitPort(blob.stream.cancel());
          throw new WorkshopReviewError(
            'REVIEW_DATA_INTEGRITY_FAILED',
            'The Workshop review asset metadata is inconsistent',
          );
        }
        const bytes = yield* readVerifiedWorkshopBlob(blob, source);
        if (!bytes) {
          throw integrityFailure(
            'The Workshop review asset bytes do not match their frozen identity',
          );
        }
        return Object.freeze({
          stream: streamVerifiedBlob(bytes),
          metadata: Object.freeze({
            size: source.byteLength,
            contentType: source.mimeType,
          }),
        });
      }));
    },
  });
}
