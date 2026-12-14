import 'server-only';

import { assetIdSchema } from '@daoyuan/domain/mod-content/primitives';
import { rejectMissingWorkshopActor } from '@daoyuan/workshop-governance/identity/server/request-actor';
import {
  workshopReadOnlyRequestIdentity,
} from '@/app/workshop/_lib/read-only-request-identity';
import {
  WorkshopReviewProtocolSchemaVersion,
  getReviewAssetPreviewCommandSchemaV1,
} from '@daoyuan/review/domain';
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
  WORKSHOP_API_NO_STORE_HEADERS,
  hasNoQueryParameters,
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

const submissionAssetParametersSchema = getReviewAssetPreviewCommandSchemaV1.shape.data;

const REVIEW_PREVIEW_HEADERS = Object.freeze({
  ...WORKSHOP_API_NO_STORE_HEADERS,
  'Content-Security-Policy': "default-src 'none'; sandbox",
  'Cross-Origin-Resource-Policy': 'same-origin',
} satisfies Readonly<Record<string, string>>);

type DynamicParameters = Readonly<Record<string, string | string[]>>;

const readPersistence = createDrizzleWorkshopReviewReadPersistence();
const assetPersistence = createDrizzleWorkshopReviewAssetPersistence();

export function workshopReviewAssetPreviewHttpHandler(
  request: Request,
  params: Promise<DynamicParameters>,
): Promise<Response> {
  return runPromise(Effect.gen(function* () {
    if (process.env.DAOYUAN_WORKSHOP_ZONE_ENABLED !== 'true') {
      return workshopReviewHttpError('NOT_FOUND');
    }
    const parameters = yield* readWorkshopRouteParameters(params, submissionAssetParametersSchema);
    if (!parameters) return workshopReviewHttpError('NOT_FOUND');
    if (!hasNoQueryParameters(request)) return workshopReviewHttpError('INVALID_REQUEST');
    const command = getReviewAssetPreviewCommandSchemaV1.parse({
      schemaVersion: WorkshopReviewProtocolSchemaVersion,
      data: parameters,
    });

    return yield* portStep(() => respondWorkshopRoute('review', Effect.gen(function* () {
      const prepared = yield* portStep(() => workshopReadOnlyRequestIdentity.withReadOnlyActor(
        request,
        (actor, transaction) => runPromise(Effect.gen(function* () {
          // Visibility and the one frozen image entry; the submission's
          // content, snapshot and report are never loaded for a preview.
          const submission = yield* portStep(() => readReviewSubmissionAccess(
            readPersistence,
            transaction,
            command.data.submissionId,
          ));
          requireVisibleReviewAccess(actor, submission);
          return unwrapReviewPersistence(
            (yield* portStep(() => assetPersistence.readSubmissionAsset(
              transaction,
              submission,
              assetIdSchema.parse(command.data.assetId),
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
          ...REVIEW_PREVIEW_HEADERS,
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
