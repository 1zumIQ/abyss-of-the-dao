import { wellFormedUnicodeTextSchema } from '@daoyuan/schema/text';

export const workshopDymodDisplayLabelSchemaV1 = wellFormedUnicodeTextSchema
  .refine((value) => value.normalize('NFC') === value)
  .refine((value) => !value.includes('\r'))
  .min(1)
  .refine((value) => value === value.trim())
  .max(256);
