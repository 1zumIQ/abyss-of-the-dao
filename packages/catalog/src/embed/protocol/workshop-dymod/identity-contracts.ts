import { z } from 'zod';

import { IMAGE_NAME_MAX_LENGTH } from '@daoyuan/catalog/images/limits';
import { workshopDymodDisplayLabelSchemaV1 } from './text-contracts';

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
  z.string().regex(
    /^dlc:daoyuan\.[a-z][a-z0-9]*(?:_[a-z0-9]+)*$/u,
  ),
  z.string().regex(
    /^mod:pub_v[1-9]\d*_[0-9a-f]{32}\.[a-z][a-z0-9]*(?:_[a-z0-9]+)*$/u,
  ),
]);

export const workshopDymodEntryIdSchemaV1 = z.string().regex(
  /^entry_[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u,
);

/** Entity names double as image index keys, so they share the image name capacity. */
export const WORKSHOP_DYMOD_ENTITY_DISPLAY_NAME_MAX_LENGTH = IMAGE_NAME_MAX_LENGTH;

export const workshopDymodEntityDisplayNameSchemaV1 =
  workshopDymodDisplayLabelSchemaV1.max(WORKSHOP_DYMOD_ENTITY_DISPLAY_NAME_MAX_LENGTH);

export const workshopDymodPackageDisplayNameSchemaV1 =
  workshopDymodDisplayLabelSchemaV1.max(120);
