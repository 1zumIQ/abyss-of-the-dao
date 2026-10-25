import { normalizedTextSchema } from '@daoyuan/schema/text';
import semver from 'semver';
import { z } from 'zod';

export const CARD_SOURCE_NAME_MAX_LENGTH = 256;

/** An exact formal name or alias that identifies one game card version. */
export const cardSourceNameSchema = normalizedTextSchema
  .min(1)
  .max(CARD_SOURCE_NAME_MAX_LENGTH);

/** The canonical exact core version of one game card. */
export const cardCoreVersionSchema = z.string()
  .regex(/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/)
  .refine(
    (value) => semver.valid(value) === value,
    'Expected a canonical core SemVer',
  );
