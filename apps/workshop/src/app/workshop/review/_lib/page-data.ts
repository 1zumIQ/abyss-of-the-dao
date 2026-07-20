import 'server-only';

import { headers } from 'next/headers';
import { z } from 'zod';

import { packageVersionSchema } from '@/modules/content/domain';
import {
  requireWorkshopCapability,
  WorkshopIdentityError,
} from '@/modules/identity/domain';
import { workshopRequestIdentity } from '@/modules/identity/server';
import {
  packageReleaseIdSchema,
  publicationAttemptDataSchemaV1,
  publicationPackageIdSchema,
  releasePublicationStatusSchema,
} from '@/modules/publication/domain';
import {
  getWorkshopPublicationRuntime,
  WorkshopPublicationError,
} from '@/modules/publication/server';
import {
  getReviewSubmissionCommandSchemaV1,
  releasePublicationIdSchema,
  requirePublicationRetryCapability,
  WorkshopReviewError,
  WorkshopReviewProtocolSchemaVersion,
  type ListReviewQueueQueryV1,
  type ReviewQueueTransportV1,
  type ReviewSubmissionDetailTransportV1,
  type ReviewSubmissionSectionQueryV1,
  type ReviewSubmissionSectionTransportV1,
} from '@/modules/review/domain';
import {
  reviewPublicationViewSchema,
  type ReviewPublicationView,
} from '@/modules/review/ui';
import { getWorkshopReviewRequestService } from '@/modules/review/server';

import { privateWorkshopPageLoader } from '../../_lib/private-page-loader';

export type ReviewPageAccess = 'authentication' | 'forbidden' | 'not_found';

export class ReviewPageAccessError extends Error {
  constructor(readonly access: ReviewPageAccess) {
    super(`Workshop review page access failed: ${access}`);
    this.name = 'ReviewPageAccessError';
  }
}

export async function captureReviewPageAccess<T>(
  read: () => Promise<T>,
): Promise<T | ReviewPageAccessError> {
  try {
    return await read();
  } catch (error) {
    if (error instanceof ReviewPageAccessError) return error;
    throw error;
  }
}

const publicationStatusReadSchema = z.strictObject({
  releasePublicationId: releasePublicationIdSchema,
  packageId: publicationPackageIdSchema,
  version: packageVersionSchema,
  status: releasePublicationStatusSchema,
  executable: z.boolean(),
  releaseId: packageReleaseIdSchema.nullable(),
  attemptCount: z.number().int().nonnegative().safe(),
  attempts: z.array(publicationAttemptDataSchemaV1).max(100),
  createdAt: z.iso.datetime({ offset: true }),
  updatedAt: z.iso.datetime({ offset: true }),
});

function mapReadError(error: unknown): never {
  if (error instanceof WorkshopIdentityError) {
    if (error.code === 'AUTHENTICATION_REQUIRED') {
      throw new ReviewPageAccessError('authentication');
    }
    if (error.code === 'FORBIDDEN' || error.code === 'PROFILE_BANNED') {
      throw new ReviewPageAccessError('forbidden');
    }
  }
  if (error instanceof WorkshopReviewError) {
    if (error.code === 'REVIEW_FORBIDDEN') {
      throw new ReviewPageAccessError('forbidden');
    }
    if (
      error.code === 'SUBMISSION_NOT_FOUND'
      || error.code === 'SUBMISSION_NOT_REVIEWABLE'
    ) {
      throw new ReviewPageAccessError('not_found');
    }
  }
  if (
    error instanceof WorkshopPublicationError
    && error.code === 'PUBLICATION_NOT_FOUND'
  ) {
    throw new ReviewPageAccessError('not_found');
  }
  throw error;
}

async function createPageRequest(pathname: string): Promise<Request> {
  const incoming = await headers();
  const requestHeaders = new Headers();
  const cookie = incoming.get('cookie');
  if (cookie) requestHeaders.set('cookie', cookie);
  return new Request(`http://workshop.internal${pathname}`, {
    method: 'GET',
    headers: requestHeaders,
    cache: 'no-store',
  });
}

export const readReviewQueuePage = privateWorkshopPageLoader(async (
  query: ListReviewQueueQueryV1,
): Promise<ReviewQueueTransportV1> => {
  try {
    return await getWorkshopReviewRequestService().listQueue(
      await createPageRequest('/workshop/review'),
      query,
    );
  } catch (error) {
    return mapReadError(error);
  }
});

export const readReviewSubmissionPage = privateWorkshopPageLoader(async (
  submissionId: string,
): Promise<Readonly<{
  detail: ReviewSubmissionDetailTransportV1;
}>> => {
  const command = getReviewSubmissionCommandSchemaV1.parse({
    schemaVersion: WorkshopReviewProtocolSchemaVersion,
    data: { submissionId },
  });
  try {
    const request = await createPageRequest(
      `/workshop/review/submissions/${submissionId}`,
    );
    const detail = await getWorkshopReviewRequestService().getSubmission(
      request,
      command,
    );
    return Object.freeze({ detail });
  } catch (error) {
    if (error instanceof ReviewPageAccessError) throw error;
    return mapReadError(error);
  }
});

export const readReviewSubmissionSectionPage = privateWorkshopPageLoader(async (
  submissionId: string,
  query: ReviewSubmissionSectionQueryV1,
): Promise<ReviewSubmissionSectionTransportV1> => {
  const command = getReviewSubmissionCommandSchemaV1.parse({
    schemaVersion: WorkshopReviewProtocolSchemaVersion,
    data: { submissionId },
  });
  try {
    return await getWorkshopReviewRequestService().getSubmissionSection(
      await createPageRequest(`/workshop/review/submissions/${submissionId}`),
      command,
      query,
    );
  } catch (error) {
    if (error instanceof ReviewPageAccessError) throw error;
    return mapReadError(error);
  }
});

export const readReviewPublicationPage = privateWorkshopPageLoader(async (
  releasePublicationId: string,
): Promise<ReviewPublicationView> => {
  const parsedPublicationId = releasePublicationIdSchema.parse(releasePublicationId);
  const request = await createPageRequest(
    `/workshop/review/publications/${parsedPublicationId}`,
  );
  try {
    const actor = await workshopRequestIdentity.readActor(request);
    if (!actor) throw new ReviewPageAccessError('authentication');

    // Reject ordinary publishers before resolving a reviewer-only identifier.
    requireWorkshopCapability(actor, 'review_mod');
    const status = publicationStatusReadSchema.parse(
      await getWorkshopPublicationRuntime().administrationService
        .readPublicationStatus(parsedPublicationId),
    );
    try {
      requirePublicationRetryCapability(
        actor,
        status.packageId.startsWith('dlc:') ? 'dlc' : 'mod',
      );
    } catch (error) {
      if (
        error instanceof WorkshopIdentityError
        && (error.code === 'FORBIDDEN' || error.code === 'PROFILE_BANNED')
      ) {
        throw new ReviewPageAccessError('not_found');
      }
      throw error;
    }

    return reviewPublicationViewSchema.parse({
      releasePublicationId: status.releasePublicationId,
      packageId: status.packageId,
      version: status.version,
      status: status.status,
      canRetry: status.status === 'pending' || status.executable,
      releaseId: status.releaseId,
      attemptCount: status.attemptCount,
      attempts: status.attempts.map((attempt) => ({
        attemptId: attempt.attemptId,
        reason: attempt.reason,
        status: attempt.status,
        createdAt: attempt.createdAt,
        startedAt: attempt.startedAt,
        finishedAt: attempt.finishedAt,
        failure: attempt.failure === null ? null : attempt.failure.data,
      })),
      createdAt: status.createdAt,
      updatedAt: status.updatedAt,
    });
  } catch (error) {
    if (error instanceof ReviewPageAccessError) throw error;
    return mapReadError(error);
  }
});
