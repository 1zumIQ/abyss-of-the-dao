import 'server-only';

import { Buffer } from 'node:buffer';

import {
  normalizedPrivateImageMetadataSchemaV1,
  WORKSHOP_IMAGE_NORMALIZATION_PROFILE,
  WORKSHOP_RAW_IMAGE_MAX_BYTES,
  type NormalizedPrivateImageMetadataV1,
} from '@/modules/assets/domain';
import {
  PublicationImageVerificationError,
} from '@/modules/publication/server/image-verifier-error';

import {
  LQIP_MAX_BYTES,
  WEBP_DATA_URL_PREFIX,
  inspectNormalizedWebp,
  sha256,
  verifyProviderDecode,
} from './image-primitives';

function verificationFailure(cause?: unknown): never {
  throw new PublicationImageVerificationError(
    cause === undefined ? undefined : { cause },
  );
}

function decodeBlurDataURL(value: string): Uint8Array {
  const bytes = Buffer.from(value.slice(WEBP_DATA_URL_PREFIX.length), 'base64');
  if (bytes.byteLength <= 0 || bytes.byteLength > LQIP_MAX_BYTES) {
    verificationFailure();
  }
  return bytes;
}

export async function verifyNormalizedPublicationImage(
  bytes: Uint8Array,
  rawExpected: NormalizedPrivateImageMetadataV1,
): Promise<void> {
  const expected = normalizedPrivateImageMetadataSchemaV1.safeParse(rawExpected);
  if (!expected.success) verificationFailure(expected.error);
  if (
    bytes.byteLength !== expected.data.byteLength
    || await sha256(bytes) !== expected.data.sha256
  ) verificationFailure();

  try {
    const normalizedInfo = inspectNormalizedWebp(bytes, { lossless: true });
    if (
      normalizedInfo.width !== expected.data.width
      || normalizedInfo.height !== expected.data.height
    ) verificationFailure();
    await verifyProviderDecode(bytes, expected.data, WORKSHOP_RAW_IMAGE_MAX_BYTES);

    const lqipBytes = decodeBlurDataURL(expected.data.blurDataURL);
    const lqipInfo = inspectNormalizedWebp(lqipBytes, { lossless: false });
    if (
      lqipInfo.width > WORKSHOP_IMAGE_NORMALIZATION_PROFILE.lqip.maxEdge
      || lqipInfo.height > WORKSHOP_IMAGE_NORMALIZATION_PROFILE.lqip.maxEdge
    ) verificationFailure();
    await verifyProviderDecode(lqipBytes, lqipInfo, LQIP_MAX_BYTES);
  } catch (error) {
    if (error instanceof PublicationImageVerificationError) throw error;
    verificationFailure(error);
  }
}
