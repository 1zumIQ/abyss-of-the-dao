import 'server-only';

import {
  createWorkshopRegistryBackedRequestIdentity,
} from '@/app/workshop/_lib/request-identity-runtime';
import { rejectWorkshopBrowserMutation } from '@/app/workshop/api/_lib/browser-mutation';
import {
  WORKSHOP_API_NO_STORE_HEADERS,
  hasNoQueryParameters,
  parseWorkshopJson,
  readWorkshopRouteParameters,
} from '@/app/workshop/api/_lib/http';
import {
  createAuthorRejectedRevision,
} from '@daoyuan/editor/authoring/server/rejected-revision';
import {
  WorkshopReviewProtocolSchemaVersion,
  authorRejectedRevisionTransportResponseSchemaV1,
  createAuthorRejectedRevisionCommandSchemaV1,
  createAuthorRejectedRevisionRequestCommandSchemaV1,
  getReviewSubmissionCommandSchemaV1,
} from '@daoyuan/review/domain';
import { runCommittedWorkshopMutation } from '@daoyuan/workshop-governance/identity/server/request-actor';
import { workshopBrowserJsonResponse } from '@daoyuan/workshop-client/server/browser-json';
import { mapAndReportWorkshopHttpFailure } from '@daoyuan/workshop-observability/server/reporter';

import {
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
    const mutation = await runCommittedWorkshopMutation(
      requestIdentity,
      request,
      (actor, transaction) => createAuthorRejectedRevision(actor, transaction, command),
      process.env,
    );
    return workshopBrowserJsonResponse(authorRejectedRevisionTransportResponseSchemaV1, {
      schemaVersion: WorkshopReviewProtocolSchemaVersion,
      data: mutation.value,
    }, {
      status: mutation.changed ? 201 : 200,
      headers: WORKSHOP_API_NO_STORE_HEADERS,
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
