'use client';
import { createdPackageDraftSchemaV1 } from '@daoyuan/editor/authoring/domain/contracts';
import type { WorkshopPackageType } from '@daoyuan/content/workshop-identity';

import { jsonRequest, requestData } from './request';

const PACKAGE_CREATE_REQUEST_DEADLINE_MS = 15_000;

export function createWorkshopPackage(input: Readonly<{
  type: WorkshopPackageType;
  clientRequestId: string;
  displayName: string;
  slug: string;
}>) {
  return requestData(
    `/workshop/api/authoring/${input.type === 'mod' ? 'mods' : 'dlcs'}`,
    createdPackageDraftSchemaV1,
    {
      ...jsonRequest('POST', {
        schemaVersion: 1,
        data: {
          clientRequestId: input.clientRequestId,
          displayName: input.displayName,
          slug: input.slug,
        },
      }),
      signal: AbortSignal.timeout(PACKAGE_CREATE_REQUEST_DEADLINE_MS),
    },
  );
}
