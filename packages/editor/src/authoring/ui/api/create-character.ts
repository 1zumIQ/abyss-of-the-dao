'use client';
import { createdPackageDraftSchemaV1 } from '@daoyuan/editor/authoring/domain/contracts';

import { jsonRequest, requestData } from './request';

export function createWorkshopCharacter(input: Readonly<{
  clientRequestId: string;
  characterName: string;
}>) {
  return requestData('/workshop/api/authoring/characters', createdPackageDraftSchemaV1, {
    ...jsonRequest('POST', { schemaVersion: 1, data: input }),
    signal: AbortSignal.timeout(15_000),
  });
}
