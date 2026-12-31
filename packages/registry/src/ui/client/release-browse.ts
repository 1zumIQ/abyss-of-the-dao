'use client';

import * as Effect from 'effect/Effect';
import * as z from 'zod';

import { portStep } from '@daoyuan/effect-kit/ports';
import { requestWorkshopData, WorkshopDataError } from '@daoyuan/workshop-client/data';
import {
  releaseBrowseCodec,
  releaseBrowseUrl,
  releaseBrowseViewMatches,
  type ConsumerReleaseContentViewV1,
  type ReleaseBrowseIdentity,
} from '@daoyuan/registry/domain/release-browse';

import { fetchPublicPreview } from './entry-preview-request';

export function sameRelease(left: ReleaseBrowseIdentity, right: ReleaseBrowseIdentity): boolean {
  return left.packageId === right.packageId && left.version === right.version
    && left.availability === right.availability && left.documentSha256 === right.documentSha256;
}

/** A published page read, never a request for a document, artifact or user state. */
export const readReleaseBrowse = Effect.fn('registry.read-release-view')(function* <Request extends ConsumerReleaseContentViewV1>(
  identity: ReleaseBrowseIdentity,
  request: Request,
) {
  return yield* portStep((signal) => requestWorkshopData(
    releaseBrowseUrl(identity, request),
    releaseBrowseCodec.currentSchema.transform(({ data }, context) => {
      if (sameRelease(identity, data) && releaseBrowseViewMatches(identity, request, data.view)) return data.view;
      context.addIssue({ code: 'custom', message: 'Unexpected release or view' });
      return z.NEVER;
    }),
    { subsystem: 'registry', operation: 'read_release_content' },
    { fetch: fetchPublicPreview, signal },
  ), (error) => error instanceof WorkshopDataError ? error : undefined).pipe(
    Effect.timeoutOrElse({
      duration: '30 seconds',
      orElse: () => Effect.fail(new WorkshopDataError('request-failed', 'Release view timed out')),
    }),
  );
});
