'use client';

import {
  deletedDraftAssetSchemaV1,
  renamedDraftAssetSchemaV1,
} from '@/modules/authoring/domain/asset-mutations';
import {
  savedAuthoringDraftSchemaV1,
} from '@/modules/authoring/domain/contracts';
import {
  workshopAuthoringAssetsReadModelSchemaV1,
  workshopAuthoringStyleListSchemaV1,
  workshopAuthoringStyleReadModelSchemaV1,
  type WorkshopAuthoringAssetsReadModelV1,
  type WorkshopAuthoringStyleListV1,
  type WorkshopAuthoringStyleReadModelV1,
} from '@/modules/authoring/domain/editor-read-model';

import type { DraftSectionSaveResult } from '../state/draft-mutation-coordinator';
import {
  draftPath,
  encoded,
  jsonRequest,
  requestData,
} from './request';

function styleName(path: string): string {
  if (!path.startsWith('assets/') || path.slice('assets/'.length).includes('/')) {
    throw new TypeError('Expected a canonical Workshop CSS path');
  }
  return path.slice('assets/'.length);
}

export function getStyleList(
  draftId: string,
): Promise<WorkshopAuthoringStyleListV1> {
  return requestData(
    draftPath(draftId, '/styles'),
    workshopAuthoringStyleListSchemaV1,
  );
}

export function getStyle(
  draftId: string,
  path: string,
): Promise<WorkshopAuthoringStyleReadModelV1> {
  return requestData(
    draftPath(draftId, `/styles/${encoded(styleName(path))}`),
    workshopAuthoringStyleReadModelSchemaV1,
  );
}

export function createStyle(input: Readonly<{
  draftId: string;
  expectedRevision: number;
  path: string;
  content: string;
}>): Promise<DraftSectionSaveResult> {
  const { draftId, ...data } = input;
  return requestData(
    draftPath(draftId, '/styles'),
    savedAuthoringDraftSchemaV1,
    jsonRequest('POST', { schemaVersion: 1, data }),
  );
}

export function updateStyle(input: Readonly<{
  draftId: string;
  expectedRevision: number;
  path: string;
  content: string;
}>): Promise<DraftSectionSaveResult> {
  const { draftId, path, ...data } = input;
  return requestData(
    draftPath(draftId, `/styles/${encoded(styleName(path))}`),
    savedAuthoringDraftSchemaV1,
    jsonRequest('PUT', { schemaVersion: 1, data }),
  );
}

export function deleteStyle(input: Readonly<{
  draftId: string;
  expectedRevision: number;
  path: string;
}>): Promise<DraftSectionSaveResult> {
  const { draftId, path, ...data } = input;
  return requestData(
    draftPath(draftId, `/styles/${encoded(styleName(path))}`),
    savedAuthoringDraftSchemaV1,
    jsonRequest('DELETE', { schemaVersion: 1, data }),
  );
}

export function reorderStyles(input: Readonly<{
  draftId: string;
  expectedRevision: number;
  styleOrder: readonly string[];
}>): Promise<DraftSectionSaveResult> {
  const { draftId, ...data } = input;
  return requestData(
    draftPath(draftId, '/style-order'),
    savedAuthoringDraftSchemaV1,
    jsonRequest('PUT', { schemaVersion: 1, data }),
  );
}

export function getAssets(
  draftId: string,
): Promise<WorkshopAuthoringAssetsReadModelV1> {
  return requestData(
    draftPath(draftId, '/assets'),
    workshopAuthoringAssetsReadModelSchemaV1,
  );
}

export function renameAsset(input: Readonly<{
  draftId: string;
  assetId: string;
  expectedRevision: number;
  path: string;
}>) {
  const { draftId, assetId, ...data } = input;
  return requestData(
    draftPath(draftId, `/assets/${encoded(assetId)}`),
    renamedDraftAssetSchemaV1,
    jsonRequest('PATCH', { schemaVersion: 1, data }),
  );
}

export function deleteAsset(input: Readonly<{
  draftId: string;
  assetId: string;
  expectedRevision: number;
}>) {
  const { draftId, assetId, ...data } = input;
  return requestData(
    draftPath(draftId, `/assets/${encoded(assetId)}`),
    deletedDraftAssetSchemaV1,
    jsonRequest('DELETE', { schemaVersion: 1, data }),
  );
}

export function deleteCover(input: Readonly<{
  draftId: string;
  assetId: string;
  expectedRevision: number;
}>) {
  const { draftId, ...data } = input;
  return requestData(
    draftPath(draftId, '/cover'),
    deletedDraftAssetSchemaV1,
    jsonRequest('DELETE', { schemaVersion: 1, data }),
  );
}
