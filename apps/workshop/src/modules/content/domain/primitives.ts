import { z } from 'zod';

export const normalizedTextSchema = z.string()
  .refine((value) => value.normalize('NFC') === value, {
    message: 'Text must use NFC normalization',
  })
  .refine((value) => !value.includes('\r'), {
    message: 'Text must use LF line endings',
  });

export const labelSchema = z.string()
  .min(1)
  .refine((value) => value === value.trim(), {
    message: 'Label must not have surrounding whitespace',
  })
  .refine((value) => value.normalize('NFC') === value, {
    message: 'Label must use NFC normalization',
  })
  .refine((value) => !value.includes('\r'), {
    message: 'Label must use LF line endings',
  });

export const blobIdSchema = z.string().regex(/^sha256:[0-9a-f]{64}$/);
export const sha256Schema = z.string().regex(/^[0-9a-f]{64}$/);

export const assetIdSchema = z.string().regex(
  /^asset_[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
);

export const entryIdSchema = z.string().regex(
  /^entry_[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
);

export const variantIdSchema = z.string().regex(
  /^variant_[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
);

export type BlobId = z.infer<typeof blobIdSchema>;
export type Sha256 = z.infer<typeof sha256Schema>;
export type AssetId = z.infer<typeof assetIdSchema>;
export type EntryId = z.infer<typeof entryIdSchema>;
export type VariantId = z.infer<typeof variantIdSchema>;
