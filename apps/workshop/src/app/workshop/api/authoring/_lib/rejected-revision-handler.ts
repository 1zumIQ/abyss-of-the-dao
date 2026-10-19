import 'server-only';

import {
  createWorkshopRegistryBackedRequestIdentity,
} from '@/app/workshop/_lib/request-identity-runtime';
import { rejectWorkshopBrowserMutation } from '@/app/workshop/api/_lib/browser-mutation';
import {
  hasNoQueryParameters,
  parseWorkshopJson,
  readWorkshopRouteParameters,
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

export async function createAuthorRejectedRevisionHttpHandler(
  request: Request,
  params: Promise<DynamicParameters>,
): Promise<Response> {
  if (process.env.DAOYUAN_WORKSHOP_ZONE_ENABLED !== 'true') {
    return workshopReviewHttpError('NOT_FOUND');
  }
  const rejected = rejectWorkshopBrowserMutation(
    request, process.env, 'review', 'create_rejected_revision', workshopReviewHttpError,
  );
  if (rejected) return rejected;
  const parameters = await readWorkshopRouteParameters(params, submissionParametersSchema);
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
