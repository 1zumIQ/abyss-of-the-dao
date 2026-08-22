'use client';

import {
  createdNextVersionDraftSchemaV1,
  createdPackageDraftSchemaV1,
  deletedUnpublishedPackageSchemaV1,
} from '@/modules/authoring/domain/contracts';
import {
  authorRejectedRevisionTransportResponseSchemaV1,
  authorSubmissionRejectionTransportResponseSchemaV1,
  type AuthorRejectedRevisionTransportV1,
  type AuthorSubmissionRejectionTransportV1,
} from '@/modules/review/domain';

import {
  encoded,
  jsonRequest,
  requestData,
  requestEnvelope,
} from './request';

const PACKAGE_REQUEST_DEADLINE_MS = 15_000;

function packageRequest(init?: RequestInit): RequestInit {
  return {
    ...init,
    signal: AbortSignal.timeout(PACKAGE_REQUEST_DEADLINE_MS),
  };
}

export function createWorkshopPackage(input: Readonly<{
  type: 'mod' | 'dlc';
  displayName: string;
  slug: string;
}>) {
  return requestData(
    `/workshop/api/authoring/${input.type === 'mod' ? 'mods' : 'dlcs'}`,
    createdPackageDraftSchemaV1,
    packageRequest(jsonRequest('POST', {
      schemaVersion: 1,
      data: { displayName: input.displayName, slug: input.slug },
    })),
  );
}

export function createNextVersionDraft(packageRecordId: string) {
  return requestData(
    `/workshop/api/authoring/packages/${encoded(packageRecordId)}/next-version`,
    createdNextVersionDraftSchemaV1,
    packageRequest(
      jsonRequest('POST', {
        schemaVersion: 1,
        data: { packageRecordId },
      }),
    ),
  );
}

export async function getSubmissionRejection(
  submissionId: string,
): Promise<AuthorSubmissionRejectionTransportV1> {
  const response = await requestEnvelope(
    `/workshop/api/authoring/submissions/${encoded(submissionId)}/rejection`,
    authorSubmissionRejectionTransportResponseSchemaV1,
    packageRequest(),
  );
  return response.data;
}

export async function createRejectedRevision(
  submissionId: string,
  revisionCasToken: string,
): Promise<AuthorRejectedRevisionTransportV1> {
  const response = await requestEnvelope(
    `/workshop/api/authoring/submissions/${encoded(submissionId)}/revision`,
    authorRejectedRevisionTransportResponseSchemaV1,
    packageRequest(jsonRequest('POST', {
      schemaVersion: 1,
      data: { submissionId, revisionCasToken },
    })),
  );
  return response.data;
}

export function deleteUnpublishedPackage(packageRecordId: string) {
  return requestData(
    `/workshop/api/authoring/packages/${encoded(packageRecordId)}`,
    deletedUnpublishedPackageSchemaV1,
    packageRequest(jsonRequest('DELETE', {
      schemaVersion: 1,
      data: { packageRecordId },
    })),
  );
}
