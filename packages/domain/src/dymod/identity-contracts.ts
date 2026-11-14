import { z } from 'zod';

import { IMAGE_NAME_MAX_LENGTH } from '@daoyuan/content/images/limits';
import {
  WORKSHOP_DLC_PACKAGE_ID_PATTERN,
  WORKSHOP_MOD_PACKAGE_ID_PATTERN,
  WORKSHOP_RELEASE_ENTRY_ID_PATTERN,
} from '@daoyuan/content/workshop-identity';
import { workshopNormalizedLabelSchema } from './content-text';

const stableVersionPattern = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/u;

/** Canonical stable SemVer with the same safe numeric bounds as node-semver. */
export const workshopDymodVersionSchemaV1 = z.string().max(256).refine((value) => {
  const match = stableVersionPattern.exec(value);
  return match !== null
    && match[0] === value
    && match.slice(1).every((component) => (
      Number.isSafeInteger(Number(component))
    ));
}, 'Expected a canonical stable SemVer with safe numeric components');

export const workshopDymodPackageIdSchemaV1 = z.union([
  z.string().regex(WORKSHOP_DLC_PACKAGE_ID_PATTERN),
  z.string().regex(WORKSHOP_MOD_PACKAGE_ID_PATTERN),
]);

/** A package's type is the namespace of its ID; `null` for an ID outside the Workshop grammar. */
export function workshopDymodPackageType(packageId: string): 'dlc' | 'mod' | null {
  if (WORKSHOP_DLC_PACKAGE_ID_PATTERN.test(packageId)) return 'dlc';
  if (WORKSHOP_MOD_PACKAGE_ID_PATTERN.test(packageId)) return 'mod';
  return null;
}

export const workshopDymodEntryIdSchemaV1 = z.string().regex(WORKSHOP_RELEASE_ENTRY_ID_PATTERN);

/** Entity names double as image index keys, so they share the image name capacity. */
export const WORKSHOP_DYMOD_ENTITY_DISPLAY_NAME_MAX_LENGTH = IMAGE_NAME_MAX_LENGTH;

export const workshopDymodEntityDisplayNameSchemaV1 =
  workshopNormalizedLabelSchema.max(WORKSHOP_DYMOD_ENTITY_DISPLAY_NAME_MAX_LENGTH);

export const workshopDymodPackageDisplayNameSchemaV1 =
  workshopNormalizedLabelSchema.max(120);
