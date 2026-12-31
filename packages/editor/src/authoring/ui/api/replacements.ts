'use client';
import {
  workshopReplacementOriginalSchemaV1,
  workshopReplacementTargetListSchemaV1,
  type WorkshopReplacementOriginalV1,
  type WorkshopReplacementTargetListV1,
} from '@daoyuan/editor/authoring/domain';
import type { WorkshopEntryPatchTarget } from '@daoyuan/domain/entry-patch';
import { authoring, requestData } from './request';

/** The exact original of a target at one owner version. */
export function getReplacementOriginal(
  target: WorkshopEntryPatchTarget,
  ownerVersion: string,
): Promise<WorkshopReplacementOriginalV1> {
  const query = new URLSearchParams({ ...target, ownerVersion });
  return requestData(`/workshop/api/authoring/entry-originals?${query}`, workshopReplacementOriginalSchemaV1, authoring('get_replacement_original'));
}

/** The entries one owner version offers as targets. */
export function listReplacementTargets(
  ownerId: string,
  ownerVersion: string,
): Promise<WorkshopReplacementTargetListV1> {
  const query = new URLSearchParams({ ownerId, ownerVersion });
  return requestData(`/workshop/api/authoring/entry-targets?${query}`, workshopReplacementTargetListSchemaV1, authoring('list_replacement_targets'));
}
