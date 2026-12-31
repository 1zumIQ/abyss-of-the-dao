'use client';
import { createdPackageDraftSchemaV1 } from '@daoyuan/editor/authoring/domain';
import type { WorkshopPackageType } from '@daoyuan/content/workshop-identity';

import { authoring, jsonRequest, requestData } from './request';
import { sendWithin } from './request-deadline';

const PACKAGE_CREATE_REQUEST_DEADLINE = '15 seconds';

export function createWorkshopPackage(input: Readonly<{
  type: WorkshopPackageType;
  clientRequestId: string;
  displayName: string;
  slug: string;
}>) {
  return sendWithin(PACKAGE_CREATE_REQUEST_DEADLINE, (signal) => requestData(
    `/workshop/api/authoring/${input.type === 'mod' ? 'mods' : 'dlcs'}`,
    createdPackageDraftSchemaV1,
    authoring(input.type === 'mod' ? 'create_mod' : 'create_dlc'),
    {
      ...jsonRequest('POST', {
        schemaVersion: 1,
        data: {
          clientRequestId: input.clientRequestId,
          displayName: input.displayName,
          slug: input.slug,
        },
      }),
      signal,
    },
  ));
}
