'use client';
import {
  createdNextVersionDraftSchemaV1,
  deletedUnpublishedPackageSchemaV1,
} from '@daoyuan/editor/authoring/domain';
import {
  authorRejectedRevisionTransportResponseSchemaV1,
  authorSubmissionRejectionTransportResponseSchemaV1,
  type AuthorRejectedRevisionTransportV1,
  type AuthorSubmissionRejectionTransportV1,
} from '@daoyuan/review/domain';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort } from '@daoyuan/effect-kit/ports';

import {
  encoded,
  jsonRequest,
  requestData,
  requestEnvelope,
} from './request';
import { sendWithin, type RequestTiming } from './request-deadline';

const PACKAGE_REQUEST_DEADLINE = '15 seconds';

/** Sends a package request that the platform aborts after the package deadline. */
function packageRequest<Value>(
  send: (signal: AbortSignal) => Promise<Value>,
  timing?: RequestTiming,
): Promise<Value> {
  return sendWithin(PACKAGE_REQUEST_DEADLINE, send, timing);
}

export function createNextVersionDraft(
  packageRecordId: string,
  clientRequestId: string,
  timing?: RequestTiming,
) {
  return packageRequest((signal) => requestData(
    `/workshop/api/authoring/packages/${encoded(packageRecordId)}/next-version`,
    createdNextVersionDraftSchemaV1,
    {
      ...jsonRequest('POST', {
        schemaVersion: 1,
        data: { clientRequestId },
      }),
      signal,
    },
  ), timing);
}

export function getSubmissionRejection(
  submissionId: string,
): Promise<AuthorSubmissionRejectionTransportV1> {
  return runPromise(Effect.gen(function* () {
    const response = yield* awaitPort(packageRequest((signal) => requestEnvelope(
      `/workshop/api/authoring/submissions/${encoded(submissionId)}/rejection`,
      authorSubmissionRejectionTransportResponseSchemaV1,
      { signal },
    )));
    return response.data;
  }));
}

export function createRejectedRevision(
  submissionId: string,
  revisionCasToken: string,
): Promise<AuthorRejectedRevisionTransportV1> {
  return runPromise(Effect.gen(function* () {
    const response = yield* awaitPort(packageRequest((signal) => requestEnvelope(
      `/workshop/api/authoring/submissions/${encoded(submissionId)}/revision`,
      authorRejectedRevisionTransportResponseSchemaV1,
      {
        ...jsonRequest('POST', {
          schemaVersion: 1,
          data: { revisionCasToken },
        }),
        signal,
      },
    )));
    return response.data;
  }));
}

export function deleteUnpublishedPackage(packageRecordId: string) {
  return packageRequest((signal) => requestData(
    `/workshop/api/authoring/packages/${encoded(packageRecordId)}`,
    deletedUnpublishedPackageSchemaV1,
    {
      ...jsonRequest('DELETE', {
        schemaVersion: 1,
        data: {},
      }),
      signal,
    },
  ));
}
