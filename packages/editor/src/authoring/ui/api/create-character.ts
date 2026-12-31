'use client';
import { createdPackageDraftSchemaV1 } from '@daoyuan/editor/authoring/domain';

import { authoring, jsonRequest, requestData } from './request';
import { sendWithin } from './request-deadline';

const CHARACTER_CREATE_REQUEST_DEADLINE = '15 seconds';

export function createWorkshopCharacter(input: Readonly<{
  clientRequestId: string;
  characterName: string;
}>) {
  return sendWithin(CHARACTER_CREATE_REQUEST_DEADLINE, (signal) => requestData('/workshop/api/authoring/characters', createdPackageDraftSchemaV1, authoring('create_mod'), {
    ...jsonRequest('POST', { schemaVersion: 1, data: input }),
    signal,
  }));
}
