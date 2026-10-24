import { wellFormedUnicodeTextSchema } from '@daoyuan/schema/text';
import { z } from 'zod';

/** Shared capacity for entry names, host observations, and their display projections. */
export const WORKSHOP_CONTENT_NAME_MAX_LENGTH = 65_536;

// Host observations remain opaque; authored content additionally requires canonical text.
export const workshopContentNameSchema = z.string().max(WORKSHOP_CONTENT_NAME_MAX_LENGTH);

export const workshopNormalizedTextSchema = wellFormedUnicodeTextSchema
  .refine((value) => value.normalize('NFC') === value, {
    message: 'Text must use NFC normalization',
  })
  .refine((value) => !value.includes('\r'), {
    message: 'Text must use LF line endings',
  });

export const workshopNormalizedLabelSchema = workshopNormalizedTextSchema
  .min(1)
  .refine((value) => value === value.trim(), {
    message: 'Label must not have surrounding whitespace',
  });

export const workshopEntryTextSchema = workshopNormalizedTextSchema
  .max(WORKSHOP_CONTENT_NAME_MAX_LENGTH);

export const workshopEntryLabelSchema = workshopNormalizedLabelSchema
  .max(WORKSHOP_CONTENT_NAME_MAX_LENGTH);
