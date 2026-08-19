import { wellFormedUnicodeTextSchema } from '@daoyuan/schema/text';

import { IMAGE_NAME_MAX_LENGTH } from '@daoyuan/catalog/images';

export const workshopDymodDisplayLabelSchemaV1 = wellFormedUnicodeTextSchema
  .refine((value) => value.normalize('NFC') === value)
  .refine((value) => !value.includes('\r'))
  .min(1)
  .refine((value) => value === value.trim())
  .max(256);

export const workshopDymodEntityDisplayNameSchemaV1 =
  workshopDymodDisplayLabelSchemaV1.max(IMAGE_NAME_MAX_LENGTH);
