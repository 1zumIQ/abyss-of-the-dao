import 'server-only';

import {
  getReviewSubmissionCommandSchemaV1,
  reviewSubmissionPresenceResponseSchemaV1,
  WorkshopReviewProtocolSchemaVersion,
} from '@daoyuan/review/domain';
import { createDrizzleWorkshopReviewPresenceOperations } from '@daoyuan/review/server/presence';
import { workshopBrowserJsonResponse } from '@daoyuan/workshop-client/server/browser-json';
import { runCommittedWorkshopMutation } from '@daoyuan/workshop-governance/identity/server/request-actor';
import {
  createWorkshopRegistryBackedRequestIdentity,
} from '@/app/workshop/_lib/request-identity-runtime';
import { rejectWorkshopBrowserMutation } from '@/app/workshop/api/_lib/browser-mutation';
import {
  WORKSHOP_API_NO_STORE_HEADERS,
  hasNoQueryParameters,
  hasNoRequestBody,
  readWorkshopRouteParameters,
} from '@/app/workshop/api/_lib/http';

import {
  projectWorkshopReviewHttpError,
  workshopReviewHttpError,
} from './http';
import { respondWorkshopRoute } from '@/app/workshop/api/_lib/http-effect';

type DynamicParameters = Readonly<Record<string, string | string[]>>;

const submissionParametersSchema = getReviewSubmissionCommandSchemaV1.shape.data;
const requestIdentity = createWorkshopRegistryBackedRequestIdentity();
const presence = createDrizzleWorkshopReviewPresenceOperations();

/**
 * Applies the zone, browser-mutation and parameter gates; neither presence request has a query
 * or a body.
 */
async function admitPresenceRequest(
  request: Request,
  params: Promise<DynamicParameters>,
  operation: string,
): Promise<string | Response> {
  if (process.env.DAOYUAN_WORKSHOP_ZONE_ENABLED !== 'true') {
    return workshopReviewHttpError('NOT_FOUND');
  }
  const rejected = rejectWorkshopBrowserMutation(
    request, process.env, 'review', operation, workshopReviewHttpError,
  );
  if (rejected) return rejected;
  const parameters = await readWorkshopRouteParameters(params, submissionParametersSchema);
  if (!parameters) return workshopReviewHttpError('NOT_FOUND');
  if (!hasNoQueryParameters(request) || !hasNoRequestBody(request)) {
    return workshopReviewHttpError('INVALID_REQUEST');
  }
  return parameters.submissionId;
}

/**
 * A submission page's presence: PUT renews the viewer's heartbeat and names the other reviewers
 * who have the submission open; DELETE leaves it. A heartbeat is advisory; the decision itself
 * still fails when another reviewer decided first.
 */
export const workshopReviewPresenceHttpHandlers = Object.freeze({
  async renew(request: Request, params: Promise<DynamicParameters>): Promise<Response> {
    const submissionId = await admitPresenceRequest(request, params, 'renew_presence');
    if (typeof submissionId !== 'string') return submissionId;
    return respondWorkshopRoute('review', async () => {
      const value = await runCommittedWorkshopMutation(
        requestIdentity,
        request,
        (actor, transaction) => presence.renew(actor, transaction, submissionId),
        process.env,
      );
      return workshopBrowserJsonResponse(reviewSubmissionPresenceResponseSchemaV1, {
        schemaVersion: WorkshopReviewProtocolSchemaVersion,
        data: value,
      }, { headers: WORKSHOP_API_NO_STORE_HEADERS });
    }, {
      request,
      subsystem: 'review',
      operation: 'renew_presence',
      project: projectWorkshopReviewHttpError,
    });
  },

  async leave(request: Request, params: Promise<DynamicParameters>): Promise<Response> {
    const submissionId = await admitPresenceRequest(request, params, 'leave_presence');
    if (typeof submissionId !== 'string') return submissionId;
    return respondWorkshopRoute('review', async () => {
      await runCommittedWorkshopMutation(
        requestIdentity,
        request,
        (actor, transaction) => presence.leave(actor, transaction, submissionId),
        process.env,
      );
      return new Response(null, { status: 204, headers: WORKSHOP_API_NO_STORE_HEADERS });
    }, {
      request,
      subsystem: 'review',
      operation: 'leave_presence',
      project: projectWorkshopReviewHttpError,
    });
  },
});
