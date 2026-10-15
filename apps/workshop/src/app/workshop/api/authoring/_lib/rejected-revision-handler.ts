import 'server-only';

import {
  createWorkshopRegistryBackedRequestIdentity,
} from '@/app/workshop/_lib/request-identity-runtime';
import {
  evaluateWorkshopBrowserMutation,
  reportWorkshopBrowserMutationConfigurationFailure,
} from '@/app/workshop/api/_lib/browser-mutation';
import {
  hasNoQueryParameters,
  parseWorkshopJson,
} from '@/app/workshop/api/_lib/http';
import {
  createAuthorRejectedRevision,
} from '@/modules/authoring/server/rejected-revision';
import { commitWorkshopProfileMutation } from '@/modules/identity/server/profile-persistence';
import {
  WorkshopReviewProtocolSchemaVersion,
  authorRejectedRevisionTransportResponseSchemaV1,
  createAuthorRejectedRevisionCommandSchemaV1,
  createAuthorRejectedRevisionRequestCommandSchemaV1,
  getReviewSubmissionCommandSchemaV1,
} from '@/modules/review/domain';
import { workshopBrowserJsonResponse } from '@/platform/browser-json';
import { mapAndReportWorkshopHttpFailure } from '@/platform/observability/server/reporter';

import {
  WORKSHOP_REVIEW_NO_STORE_HEADERS,
  projectWorkshopReviewHttpError,
  workshopReviewHttpError,
} from '../../review/_lib/http';

type DynamicParameters = Readonly<Record<string, string | string[]>>;

const requestIdentity = createWorkshopRegistryBackedRequestIdentity();
const submissionParametersSchema = getReviewSubmissionCommandSchemaV1.shape.data;

async function readSubmissionParameters(
  params: Promise<DynamicParameters>,
): Promise<{ submissionId: string } | null> {
  try {
    const parsed = submissionParametersSchema.safeParse(await params);
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export async function createAuthorRejectedRevisionHttpHandler(
  request: Request,
  params: Promise<DynamicParameters>,
): Promise<Response> {
  if (process.env.DAOYUAN_WORKSHOP_ZONE_ENABLED !== 'true') {
    return workshopReviewHttpError('NOT_FOUND');
  }
  const boundary = evaluateWorkshopBrowserMutation(request, process.env);
  if (!boundary.ok) {
    return boundary.reason === 'CONFIGURATION_INVALID'
      ? reportWorkshopBrowserMutationConfigurationFailure(
        request, workshopReviewHttpError('SERVICE_UNAVAILABLE'), 'review', 'create_rejected_revision',
      )
      : workshopReviewHttpError('FORBIDDEN');
  }
  const parameters = await readSubmissionParameters(params);
  if (!parameters) return workshopReviewHttpError('NOT_FOUND');
  if (!hasNoQueryParameters(request)) return workshopReviewHttpError('INVALID_REQUEST');
  const body = await parseWorkshopJson(
    request,
    createAuthorRejectedRevisionCommandSchemaV1,
  );
  if (!body.ok) return workshopReviewHttpError(body.code, body.status);
  const command = createAuthorRejectedRevisionRequestCommandSchemaV1.parse({
    submissionId: parameters.submissionId,
    ...body.value.data,
  });

  try {
    const mutation = await requestIdentity.withMutationActor(
      request,
      async (actor, transaction) => commitWorkshopProfileMutation(
        await createAuthorRejectedRevision(actor, transaction, command),
      ),
      process.env,
    );
    return workshopBrowserJsonResponse(authorRejectedRevisionTransportResponseSchemaV1, {
      schemaVersion: WorkshopReviewProtocolSchemaVersion,
      data: mutation.result.value,
    }, {
      status: mutation.result.changed ? 201 : 200,
      headers: WORKSHOP_REVIEW_NO_STORE_HEADERS,
    });
  } catch (error) {
    return mapAndReportWorkshopHttpFailure(
      error,
      'review',
      'create_rejected_revision',
      projectWorkshopReviewHttpError,
      request,
    );
  }
}
