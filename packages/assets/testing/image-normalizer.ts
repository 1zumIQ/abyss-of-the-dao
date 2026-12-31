import 'server-only';

import { IMAGE_BLUR_DATA_URL_MAX_LENGTH } from '@daoyuan/content/images/limits';
import { normalizeStaticWebp } from '@daoyuan/data/image-normalizer';
import {
  normalizedPrivateImageMetadataSchemaV1,
  WORKSHOP_IMAGE_LQIP_OPTIONS,
  WORKSHOP_IMAGE_NORMALIZER_OPTIONS,
} from '@daoyuan/domain/assets';
import { WORKSHOP_DYMOD_IMAGE_NORMALIZER_VERSION } from '@daoyuan/domain/dymod/contracts';
import type {
  NormalizedWorkshopImage,
  NormalizeWorkshopImageInput,
} from '@daoyuan/assets/server/image-normalizer-contract';

/**
 * A valid normalized image for persistence tests, which run without the Images
 * binding. The Worker's normalizer and its failures have their own tests in
 * apps/workshop.
 */
export async function normalizeWorkshopImage({ bytes }: NormalizeWorkshopImageInput): Promise<NormalizedWorkshopImage> {
  const image = await normalizeStaticWebp(bytes, {
    image: WORKSHOP_IMAGE_NORMALIZER_OPTIONS,
    lqip: WORKSHOP_IMAGE_LQIP_OPTIONS,
    blurDataURLMaxLength: IMAGE_BLUR_DATA_URL_MAX_LENGTH,
  }, {});
  return {
    bytes: image.bytes,
    metadata: normalizedPrivateImageMetadataSchemaV1.parse({
      ...image.metadata,
      normalizerVersion: WORKSHOP_DYMOD_IMAGE_NORMALIZER_VERSION,
      blobId: `sha256:${image.metadata.sha256}`,
    }),
  };
}
