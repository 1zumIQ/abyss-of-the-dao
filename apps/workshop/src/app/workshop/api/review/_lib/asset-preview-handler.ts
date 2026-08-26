import 'server-only';

import {
  WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES,
  WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE,
} from '@/modules/assets/domain';
import { assetIdSchema } from '@/modules/content/domain';
import { WorkshopIdentityError } from '@/modules/identity/domain';
import { hasWorkshopSession } from '@/modules/identity/server/request-actor';
import {
  workshopReadOnlyRequestIdentity,
} from '@/modules/identity/server/read-only-request-identity';
import {
  WorkshopReviewProtocolSchemaVersion,
  getReviewAssetPreviewCommandSchemaV1,
} from '@/modules/review/domain';
import {
  createWorkshopReviewAssetPreviewPort,
} from '@/modules/review/server/asset-preview';
import {
  createDrizzleWorkshopReviewAssetPersistence,
} from '@/modules/review/server/drizzle-asset-persistence';
import {
  createDrizzleWorkshopReviewReadPersistence,
} from '@/modules/review/server/drizzle-read-persistence';
import {
  readReviewSubmission,
  requireVisibleReviewAccess,
  unwrapReviewPersistence,
} from '@/modules/review/server/review-access';
import { hasNoQueryParameters } from '@/app/workshop/api/_lib/http';
import { mapAndReportWorkshopHttpFailure } from '@/platform/observability/server/reporter';
import { createWorkshopBlobReadPlatform } from '#workshop/provider/blob-read';
import { z } from 'zod';

import {
  WORKSHOP_REVIEW_NO_STORE_HEADERS,
  projectWorkshopReviewHttpError,
  workshopReviewHttpError,
} from './http';

const submissionAssetParametersSchema = getReviewAssetPreviewCommandSchemaV1.shape.data;
const readableByteStreamSchema = z.custom<ReadableStream<Uint8Array>>(
  (value) => value instanceof ReadableStream,
  'Review asset body must be a readable stream',
);
const previewStreamSchema = z.strictObject({
  stream: readableByteStreamSchema,
}).passthrough();
const previewResultSchema = z.strictObject({
  stream: readableByteStreamSchema,
  metadata: z.strictObject({
    size: z.number().int().positive().max(WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES).safe(),
    contentType: z.literal(WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE),
  }),
});

const REVIEW_PREVIEW_HEADERS = Object.freeze({
  ...WORKSHOP_REVIEW_NO_STORE_HEADERS,
  'Content-Security-Policy': "default-src 'none'; sandbox",
  'Cross-Origin-Resource-Policy': 'same-origin',
} satisfies Readonly<Record<string, string>>);

type DynamicParameters = Readonly<Record<string, string | string[]>>;

const readPersistence = createDrizzleWorkshopReviewReadPersistence();
const assetPersistence = createDrizzleWorkshopReviewAssetPersistence();

async function readParameters(
  params: Promise<DynamicParameters>,
): Promise<{ submissionId: string; assetId: string } | null> {
  try {
    const parsed = submissionAssetParametersSchema.safeParse(await params);
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

function authenticationRequired(): WorkshopIdentityError {
  return new WorkshopIdentityError(
    'AUTHENTICATION_REQUIRED',
    'A verified Discord session is required for Workshop review',
  );
}

function reviewPermissionRequired(): WorkshopIdentityError {
  return new WorkshopIdentityError(
    'FORBIDDEN',
    'Workshop review permission is required',
  );
}

export async function workshopReviewAssetPreviewHttpHandler(
  request: Request,
  params: Promise<DynamicParameters>,
): Promise<Response> {
  if (process.env.DAOYUAN_WORKSHOP_ZONE_ENABLED !== 'true') {
    return workshopReviewHttpError('NOT_FOUND');
  }
  const parameters = await readParameters(params);
  if (!parameters) return workshopReviewHttpError('NOT_FOUND');
  if (!hasNoQueryParameters(request)) return workshopReviewHttpError('INVALID_REQUEST');
  const command = getReviewAssetPreviewCommandSchemaV1.parse({
    schemaVersion: WorkshopReviewProtocolSchemaVersion,
    data: parameters,
  });

  try {
    const prepared = await workshopReadOnlyRequestIdentity.withReadOnlyActor(
      request,
      async (actor, transaction) => {
        const submission = await readReviewSubmission(
          readPersistence,
          transaction,
          command.data.submissionId,
        );
        requireVisibleReviewAccess(actor, submission);
        return unwrapReviewPersistence(
          await assetPersistence.readSubmissionAsset(
            transaction,
            command.data.submissionId,
            assetIdSchema.parse(command.data.assetId),
          ),
        );
      },
      process.env,
    );
    if (!prepared) {
      if (await hasWorkshopSession(request, process.env)) {
        throw reviewPermissionRequired();
      }
      throw authenticationRequired();
    }
    // The read-only database transaction is closed before Blob I/O starts.
    const previewPort = createWorkshopReviewAssetPreviewPort(
      createWorkshopBlobReadPlatform(),
    );
    const rawPreview = await previewPort.open(prepared.result.source, {
      signal: request.signal,
    });
    const parsedPreview = previewResultSchema.safeParse(rawPreview);
    if (!parsedPreview.success) {
      const parsedStream = previewStreamSchema.safeParse(rawPreview);
      if (parsedStream.success) {
        await parsedStream.data.stream.cancel().catch(() => undefined);
      }
      throw parsedPreview.error;
    }
    const preview = parsedPreview.data;
    return new Response(preview.stream, {
      headers: {
        ...REVIEW_PREVIEW_HEADERS,
        'Content-Type': preview.metadata.contentType,
        'Content-Length': String(preview.metadata.size),
      },
    });
  } catch (error) {
    return mapAndReportWorkshopHttpFailure(
      error,
      'review',
      'get_asset_preview',
      projectWorkshopReviewHttpError,
      request,
    );
  }
}
