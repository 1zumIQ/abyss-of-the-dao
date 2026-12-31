import { CARD_COMPONENT_ID_PATTERN } from '@daoyuan/content/workshop-identity';
import { packageIdSchemaV1 } from '@daoyuan/domain/mod-content/primitives';
import * as z from 'zod';

export const cardComponentIdSchema = z.string().regex(
  CARD_COMPONENT_ID_PATTERN,
  'Expected a stable DaoYuan group or component ID',
).refine((value) => value.normalize('NFC') === value, {
  message: 'Group or component ID must use NFC normalization',
});

export const resolverNodeIdSchema = z.union([
  cardComponentIdSchema,
  packageIdSchemaV1,
]);
