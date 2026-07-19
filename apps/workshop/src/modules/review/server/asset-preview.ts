import 'server-only';

import { createHash } from 'node:crypto';

import { WorkshopReviewError } from '@/modules/review/domain';
import {
  readWorkshopBlobWithinLimit,
  type WorkshopBlobPlatformPort,
} from '@/platform/blob';

import type { ReviewAssetPreviewPort } from './persistence';

/**
 * Opens only server-resolved immutable sources, buffers within the frozen byte
 * budget, and verifies the actual bytes before anything reaches an HTTP adapter.
 */
export function createWorkshopReviewAssetPreviewPort(
  blobPlatform: WorkshopBlobPlatformPort,
): ReviewAssetPreviewPort {
  return Object.freeze({
    async read(source) {
      if (
        source.environment !== blobPlatform.environment
      ) {
        throw new WorkshopReviewError(
          'REVIEW_DATA_INTEGRITY_FAILED',
          'The frozen Workshop review asset source is unavailable',
        );
      }
      const store = source.access === 'private'
        ? blobPlatform.privateStore
        : blobPlatform.publicStore;
      const blob = await store.get(source.pathname);
      if (!blob) {
        throw new WorkshopReviewError(
          'REVIEW_INFRASTRUCTURE_FAILED',
          'The Workshop review asset bytes are unavailable',
        );
      }
      if (
        blob.metadata.pathname !== source.pathname
        || blob.metadata.contentType !== source.mimeType
        || blob.metadata.size !== source.byteLength
        || blob.metadata.etag !== source.etag
        || (source.access === 'public' && (
          blob.metadata.url !== source.url
          || blob.metadata.downloadUrl !== source.downloadUrl
        ))
      ) {
        await blob.stream.cancel();
        throw new WorkshopReviewError(
          'REVIEW_DATA_INTEGRITY_FAILED',
          'The Workshop review asset metadata is inconsistent',
        );
      }
      const bytes = await readWorkshopBlobWithinLimit(blob, source.byteLength);
      if (createHash('sha256').update(bytes).digest('hex') !== source.sha256) {
        throw new WorkshopReviewError(
          'REVIEW_DATA_INTEGRITY_FAILED',
          'The Workshop review asset bytes do not match their frozen identity',
        );
      }
      return Object.freeze({
        bytes,
        contentType: source.mimeType,
        etag: source.etag,
      });
    },
  });
}
