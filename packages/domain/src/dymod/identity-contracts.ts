import * as z from 'zod';

import { IMAGE_NAME_MAX_LENGTH } from '@daoyuan/content/images/limits';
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

/** Entity names double as image index keys, so they share the image name capacity. */
export const workshopDymodEntityDisplayNameSchemaV1 =
  workshopNormalizedLabelSchema.max(IMAGE_NAME_MAX_LENGTH);

export const WORKSHOP_PACKAGE_TITLE_MAX_LENGTH = 120;
export const workshopDymodPackageDisplayNameSchemaV1 =
  workshopNormalizedLabelSchema.max(WORKSHOP_PACKAGE_TITLE_MAX_LENGTH);
