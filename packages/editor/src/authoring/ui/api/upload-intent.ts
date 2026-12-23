'use client';
import { cancelledImageUploadSchemaV1 } from '@daoyuan/domain/assets';
import * as Effect from 'effect/Effect';

import { encoded, jsonRequest, requestEnvelope } from './request';
import { requestWithin } from './request-deadline';

const UPLOAD_CANCELLATION_DEADLINE = '1500 millis';

/** Gives up an upload intent of any kind, freeing its reservation before it expires. */
export function cancelUploadIntent(uploadIntentId: string): Effect.Effect<void, unknown> {
  return requestWithin(UPLOAD_CANCELLATION_DEADLINE, (signal) => requestEnvelope(
    `/workshop/api/assets/upload-intents/${encoded(uploadIntentId)}/cancel`,
    cancelledImageUploadSchemaV1,
    { subsystem: 'assets', operation: 'cancel_upload' },
    {
      ...jsonRequest('POST', { schemaVersion: 1, data: {} }),
      keepalive: true,
      signal,
    },
  ));
}

/**
 * Cancels an intent whose upload or attach failed. The cancellation is a
 * courtesy that frees the reservation early; one that fails leaves the intent
 * to expire on the server, and the caller reports the failure that matters.
 */
export function releaseFailedIntent(uploadIntentId: string): Effect.Effect<void> {
  // The server expires the intent anyway, and the caller reports the upload or attach failure.
  return cancelUploadIntent(uploadIntentId).pipe(Effect.ignore);
}
