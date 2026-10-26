import 'server-only';

import type {
  NormalizedPrivateImageMetadataV1,
  WorkshopSourceImageMediaType,
} from '@daoyuan/domain/assets';

export type NormalizeWorkshopImageInput = Readonly<{
  bytes: Uint8Array;
  declaredMediaType: WorkshopSourceImageMediaType;
}>;

export type NormalizeWorkshopImageOptions = Readonly<{
  signal?: AbortSignal;
  /** Test seam; providers may enforce a stricter native execution deadline. */
  timeoutMs?: number;
}>;

export type NormalizedWorkshopImage = Readonly<{
  bytes: Buffer;
  metadata: NormalizedPrivateImageMetadataV1;
}>;
