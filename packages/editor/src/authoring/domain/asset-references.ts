import { assetIdSchema } from '@daoyuan/domain/mod-content/primitives';
import { validationLocatorSchemaV1 } from '@daoyuan/rules/findings';
import * as z from 'zod';

import { draftRevisionShape } from '@daoyuan/editor/domain/contracts';

import type { WorkshopAuthoringAssetDescriptorV1 } from './editor-read-model';

/** Current-only response: the places of a saved Draft that refer to each of its images. */
export const workshopAuthoringAssetReferencesSchema = z.object({
  ...draftRevisionShape,
  /** Whether every reference in the Draft resolved. If not, an image without references can still be used. */
  complete: z.boolean(),
  /** By asset ID. An unused image is absent. The cover is present even when nothing else refers to it. */
  references: z.record(assetIdSchema, z.array(validationLocatorSchemaV1)),
});
export type WorkshopAuthoringAssetReferences = z.output<typeof workshopAuthoringAssetReferencesSchema>;

/**
 * The images of a Draft that hold the same file as another one, in groups. The
 * content version is the normalized Blob, so different files never share a group.
 */
export function identicalAssetGroups<Asset extends Pick<WorkshopAuthoringAssetDescriptorV1, 'previewTarget'>>(
  assets: readonly Asset[],
): readonly (readonly Asset[])[] {
  const groups = new Map<string, Asset[]>();
  for (const asset of assets) {
    const { contentVersion } = asset.previewTarget;
    const group = groups.get(contentVersion);
    if (group) group.push(asset);
    else groups.set(contentVersion, [asset]);
  }
  return [...groups.values()].filter(({ length }) => length > 1);
}
