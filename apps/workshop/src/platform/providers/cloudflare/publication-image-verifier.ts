import 'server-only';

import { Buffer } from 'node:buffer';
import { env } from 'cloudflare:workers';

import {
  normalizedPrivateImageMetadataSchemaV1,
  WORKSHOP_IMAGE_NORMALIZATION_PROFILE,
  WORKSHOP_RAW_IMAGE_MAX_BYTES,
  WorkshopImageError,
  type NormalizedPrivateImageMetadataV1,
} from '@daoyuan/domain/assets';
import {
  WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE,
} from '@daoyuan/domain/normalized-image';
import {
  PublicationImageProviderError,
  PublicationImageVerificationError,
  type PublicationImageProviderPhase,
  type PublicationImageProviderReason,
  type PublicationImageVerificationSite,
} from '@daoyuan/publication/server/image-verifier-error';
import { reportWorkshopFailure } from '@daoyuan/workshop-observability/server/reporter';

import {
  classifyCloudflareImagesFailure,
  CLOUDFLARE_LOSSLESS_WEBP_QUALITY,
  LQIP_MAX_BYTES,
  WEBP_DATA_URL_PREFIX,
  imageStream,
  inspectNormalizedWebp,
  sha256,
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

function providerFailure(
  phase: PublicationImageProviderPhase,
  reason: PublicationImageProviderReason,
  cause?: unknown,
): never {
  const error = new PublicationImageProviderError(
    phase,
    reason,
    cause === undefined ? undefined : { cause },
  );
  reportWorkshopFailure(error, {
    level: 'warning',
    boundary: 'workflow',
    subsystem: 'publication',
    operation: 'verify_publication_image',
    errorProjection: {
      kind: 'PublicationImageProviderError',
      code: error.code,
      phase,
      reason,
    },
  });
  throw error;
}

async function fromProvider<Result>(
  phase: PublicationImageProviderPhase,
  operation: () => Result | Promise<Result>,
): Promise<Result> {
  try {
    return await operation();
  } catch (error) {
    const reason = error instanceof WorkshopImageError
      && error.code === 'NORMALIZED_SIZE_EXCEEDED'
      ? 'provider_output_limit'
      : classifyCloudflareImagesFailure(error).reason;
    providerFailure(phase, reason, error);
  }
}

async function verifyProviderDecode(
  bytes: Uint8Array,
  expected: Readonly<{ width: number; height: number }>,
  maximumSize: number,
  site: PublicationImageVerificationSite,
  image: 'main' | 'lqip',
): Promise<void> {
  const infoPhase = `${site}_${image}_info` as const;
  const info = await fromProvider(infoPhase, () => env.IMAGES.info(imageStream(bytes)));
  if (
    !('width' in info)
    || info.format !== WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE
    || info.width !== expected.width
    || info.height !== expected.height
  ) {
    providerFailure(infoPhase, 'provider_decode_mismatch');
  }

  // Force a complete provider decode; info alone may only inspect headers.
  const outputPhase = `${site}_${image}_output` as const;
  const decoded = await fromProvider(outputPhase, () => env.IMAGES
    .input(imageStream(bytes))
    .output({
      format: WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE,
      quality: CLOUDFLARE_LOSSLESS_WEBP_QUALITY,
      anim: WORKSHOP_IMAGE_NORMALIZATION_PROFILE.output.animated,
    }));
  const contentType = await fromProvider(outputPhase, () => decoded.contentType());
  if (contentType !== WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE) {
    providerFailure(outputPhase, 'provider_output_mismatch');
  }
  await fromProvider(`${site}_${image}_stream`, async () => {
    let size = 0;
    await decoded.image().pipeTo(new WritableStream<Uint8Array>({
      write(chunk) {
        size += chunk.byteLength;
        if (size > maximumSize) {
          throw new WorkshopImageError(
            'NORMALIZED_SIZE_EXCEEDED',
            'Normalized image exceeds its byte limit',
          );
        }
      },
    }));
  });
}

export async function verifyNormalizedPublicationImage(
  bytes: Uint8Array,
  rawExpected: NormalizedPrivateImageMetadataV1,
  site: PublicationImageVerificationSite = 'source',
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
    await verifyProviderDecode(
      bytes,
      expected.data,
      WORKSHOP_RAW_IMAGE_MAX_BYTES,
      site,
      'main',
    );

    const lqipBytes = decodeBlurDataURL(expected.data.blurDataURL);
    const lqipInfo = inspectNormalizedWebp(lqipBytes, { lossless: false });
    if (
      lqipInfo.width > WORKSHOP_IMAGE_NORMALIZATION_PROFILE.lqip.maxEdge
      || lqipInfo.height > WORKSHOP_IMAGE_NORMALIZATION_PROFILE.lqip.maxEdge
    ) verificationFailure();
    await verifyProviderDecode(lqipBytes, lqipInfo, LQIP_MAX_BYTES, site, 'lqip');
  } catch (error) {
    if (
      error instanceof PublicationImageVerificationError
      || error instanceof PublicationImageProviderError
    ) throw error;
    verificationFailure(error);
  }
}
