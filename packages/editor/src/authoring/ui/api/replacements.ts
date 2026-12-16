'use client';
import { savedAuthoringDraftSchemaV1 } from '@daoyuan/editor/domain/contracts';
import { createdDraftEntrySchemaV1 } from '@daoyuan/editor/domain/entry-mutations';
import { WORKSHOP_REPLACEMENT_COMMAND_SCHEMA_VERSION } from '@daoyuan/editor/domain/entry-replacements';
import {
  workshopReplacementOriginalSchemaV1,
  workshopReplacementTargetListSchemaV1,
  type WorkshopReplacementOriginalV1,
  type WorkshopReplacementTargetListV1,
} from '@daoyuan/editor/authoring/domain';
import { CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION } from '@daoyuan/domain/entry-content';
import type { WorkshopDraftEntry as KindedDraftEntry } from '@daoyuan/domain/entry-content';
import type { WorkshopEntryPatchOperation, WorkshopEntryPatchTarget } from '@daoyuan/domain/entry-patch';

import type { DraftSectionSaveResult } from '../state/draft-mutation-coordinator';
import { draftPath, encoded, jsonRequest, requestData } from './request';

/** The entry kinds of the current entry-content version. */
type WorkshopEntryKind = KindedDraftEntry['type'];

/**
 * Replacement routes of one Draft. The App serves them with the Editor's
 * `createReplacement`/`updateReplacement` section commands and the
 * replacement-original reads.
 */
const replacementApiPaths = Object.freeze({
  create: (draftId: string) => draftPath(draftId, '/replacements'),
  update: (draftId: string, entryId: string) => draftPath(draftId, `/replacements/${encoded(entryId)}`),
  original: (draftId: string, query: Readonly<{ target: WorkshopEntryPatchTarget; ownerVersion: string }>) => draftPath(
    draftId,
    `/replacement-originals?${new URLSearchParams({
      packageId: query.target.packageId,
      entryId: query.target.entryId,
      ownerVersion: query.ownerVersion,
    }).toString()}`,
  ),
  targets: (draftId: string, query: Readonly<{ ownerId: string; ownerVersion: string }>) => draftPath(
    draftId,
    `/replacement-targets?${new URLSearchParams(query).toString()}`,
  ),
});

/** The exact original of a target at one owner version. */
export function getReplacementOriginal(
  draftId: string,
  target: WorkshopEntryPatchTarget,
  ownerVersion: string,
): Promise<WorkshopReplacementOriginalV1> {
  return requestData(replacementApiPaths.original(draftId, { target, ownerVersion }), workshopReplacementOriginalSchemaV1);
}

/** The entries one owner version offers as targets. */
export function listReplacementTargets(
  draftId: string,
  ownerId: string,
  ownerVersion: string,
): Promise<WorkshopReplacementTargetListV1> {
  return requestData(replacementApiPaths.targets(draftId, { ownerId, ownerVersion }), workshopReplacementTargetListSchemaV1);
}

export function createReplacement(input: Readonly<{
  draftId: string;
  expectedRevision: number;
  type: WorkshopEntryKind;
  target: WorkshopEntryPatchTarget;
  ownerVersion: string;
  patch: readonly WorkshopEntryPatchOperation[];
}>) {
  const { draftId, ...data } = input;
  return requestData(
    replacementApiPaths.create(draftId),
    createdDraftEntrySchemaV1,
    jsonRequest('POST', {
      schemaVersion: WORKSHOP_REPLACEMENT_COMMAND_SCHEMA_VERSION,
      data: { ...data, contentVersion: CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION },
    }),
  );
}

export function updateReplacement(input: Readonly<{
  draftId: string;
  entryId: string;
  expectedRevision: number;
  target: WorkshopEntryPatchTarget;
  ownerVersion: string;
  patch: readonly WorkshopEntryPatchOperation[];
}>): Promise<DraftSectionSaveResult> {
  const { draftId, entryId, ...data } = input;
  return requestData(
    replacementApiPaths.update(draftId, entryId),
    savedAuthoringDraftSchemaV1,
    jsonRequest('PUT', {
      schemaVersion: WORKSHOP_REPLACEMENT_COMMAND_SCHEMA_VERSION,
      data: { ...data, contentVersion: CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION },
    }),
  );
}
