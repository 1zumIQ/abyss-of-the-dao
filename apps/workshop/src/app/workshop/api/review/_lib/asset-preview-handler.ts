import 'server-only';

import { rejectMissingWorkshopActor } from '@daoyuan/workshop-governance/identity/server/request-actor';
import {
  workshopReadOnlyRequestIdentity,
} from '@/app/workshop/_lib/read-only-request-identity';
import { reviewAssetPreviewParametersSchema } from '@daoyuan/review/domain';
import {
  createWorkshopReviewAssetPreviewPort,
} from '@daoyuan/review/server/asset-preview';
import {
  createDrizzleWorkshopReviewAssetPersistence,
} from '@daoyuan/review/server/drizzle-asset-persistence';
import {
  createDrizzleWorkshopReviewReadPersistence,
} from '@daoyuan/review/server/drizzle-read-persistence';
import {
  readReviewSubmissionAccess,
  requireVisibleReviewAccess,
  unwrapReviewPersistence,
} from '@daoyuan/review/server/review-access';
import {
  WORKSHOP_PRIVATE_SOURCE_HEADERS,
  readWorkshopRouteParameters,
} from '@/app/workshop/api/_lib/http';
import { createWorkshopBlobReadPlatform } from '#workshop/provider/blob-read';

import {
  projectWorkshopReviewHttpError,
  reviewActorDenials,
  workshopReviewHttpError,
} from './http';
import { respondWorkshopRoute } from '@/app/workshop/api/_lib/http-effect';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';
import { hasNoQueryParameters } from '@daoyuan/http/request-body';
import { isWorkshopZoneEnabled } from '@daoyuan/schema/workshop-runtime-environment';

type DynamicParameters = Readonly<Record<string, string | string[]>>;

const readPersistence = createDrizzleWorkshopReviewReadPersistence();
const assetPersistence = createDrizzleWorkshopReviewAssetPersistence();

export function workshopReviewAssetPreviewHttpHandler(
  request: Request,
  params: Promise<DynamicParameters>,
): Promise<Response> {
  return runPromise(Effect.gen(function* () {
    if (!isWorkshopZoneEnabled(process.env)) {
      return workshopReviewHttpError('NOT_FOUND');
    }
    const parameters = yield* readWorkshopRouteParameters(params, reviewAssetPreviewParametersSchema);
    if (!parameters) return workshopReviewHttpError('NOT_FOUND');
    if (!hasNoQueryParameters(request)) return workshopReviewHttpError('INVALID_REQUEST');

    return yield* portStep(() => respondWorkshopRoute('review', Effect.gen(function* () {
      const prepared = yield* portStep(() => workshopReadOnlyRequestIdentity.withReadOnlyActor(
        request,
        (actor, transaction) => runPromise(Effect.gen(function* () {
          // Visibility and the one frozen image entry; the submission's
          // content, snapshot and report are never loaded for a preview.
          const submission = yield* portStep(() => readReviewSubmissionAccess(
            readPersistence,
            transaction,
            parameters.submissionId,
          ));
          requireVisibleReviewAccess(actor, submission);
          return unwrapReviewPersistence(
            (yield* portStep(() => assetPersistence.readSubmissionAsset(
              transaction,
              submission,
              parameters.assetId,
            ))),
          );
        })),
        process.env,
      ));
      if (!prepared) {
        return yield* portStep(() => rejectMissingWorkshopActor(request, reviewActorDenials, process.env));
      }
      // The read-only database transaction is closed before Blob I/O starts.
      const previewPort = createWorkshopReviewAssetPreviewPort(
        createWorkshopBlobReadPlatform(),
      );
      // The port streams only bytes it verified against the frozen image identity.
      const preview = yield* portStep(() => previewPort.open(prepared.result.source, {
        signal: request.signal,
      }));
      return new Response(preview.stream, {
        headers: {
          ...WORKSHOP_PRIVATE_SOURCE_HEADERS,
          'Content-Type': preview.metadata.contentType,
          'Content-Length': String(preview.metadata.size),
        },
      });
    }), {
      request,
      subsystem: 'review',
      operation: 'get_asset_preview',
      project: projectWorkshopReviewHttpError,
    }));
  }));
}
