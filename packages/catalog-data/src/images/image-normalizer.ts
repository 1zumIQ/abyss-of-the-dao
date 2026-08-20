import 'server-only';

import { createHash } from 'node:crypto';

import sharp, {
  type Metadata,
  type Sharp,
  type SharpOptions,
  type WebpOptions,
} from 'sharp';

export const IMAGE_LQIP_MAX_EDGE = 10;
export const IMAGE_BLUR_DATA_URL_MAX_LENGTH = 2_048;

export const LOSSLESS_IMAGE_NORMALIZER_PROFILE = Object.freeze({
  resize: Object.freeze({
    width: 4_096,
    height: 4_096,
    fit: 'inside' as const,
    kernel: 'lanczos3' as const,
    withoutEnlargement: true,
    fastShrinkOnLoad: true,
  }),
  webp: Object.freeze({
    effort: 6,
    lossless: true,
  }),
});

export const IMAGE_LQIP_PROFILE = Object.freeze({
  resize: Object.freeze({
    width: IMAGE_LQIP_MAX_EDGE,
    height: IMAGE_LQIP_MAX_EDGE,
    fit: 'inside' as const,
    kernel: 'lanczos3' as const,
    withoutEnlargement: true,
    fastShrinkOnLoad: true,
  }),
  webp: Object.freeze({
    effort: 6,
    quality: 70,
  }),
});

export type StaticWebpNormalizerProfile = Readonly<{
  resize: Readonly<{
    width: number;
    height: number;
    fit: 'inside';
    kernel: 'lanczos3';
    withoutEnlargement: true;
    fastShrinkOnLoad: true;
  }>;
  webp: Readonly<WebpOptions>;
}>;

export type StaticWebpNormalizationProfile = Readonly<{
  image: StaticWebpNormalizerProfile;
  lqip: StaticWebpNormalizerProfile;
  blurDataURLMaxLength: number;
}>;

export type SharpOperationRunner = <Result>(
  pipeline: Sharp,
  operation: () => Promise<Result>,
) => Promise<Result>;

export type NormalizedStaticWebp = Readonly<{
  bytes: Buffer;
  metadata: Readonly<{
    sha256: string;
    mimeType: 'image/webp';
    width: number;
    height: number;
    byteLength: number;
    blurDataURL: string;
  }>;
}>;

const runDirectly: SharpOperationRunner = (_pipeline, operation) => operation();

export function inspectStaticImage(
  sourceBytes: Uint8Array,
  decodeOptions: SharpOptions,
  run: SharpOperationRunner = runDirectly,
): Promise<Metadata> {
  const pipeline = sharp(sourceBytes, decodeOptions);
  return run(pipeline, () => pipeline.metadata());
}

export async function normalizeStaticWebp(
  sourceBytes: Uint8Array,
  profile: StaticWebpNormalizationProfile,
  decodeOptions: SharpOptions,
  run: SharpOperationRunner = runDirectly,
): Promise<NormalizedStaticWebp> {
  // Sharp removes source metadata unless keepMetadata()/withMetadata() is used.
  const oriented = sharp(sourceBytes, {
    ...decodeOptions,
    animated: false,
  }).autoOrient();

  const imagePipeline = oriented.clone()
    .resize(profile.image.resize)
    .webp(profile.image.webp);
  const image = await run(
    imagePipeline,
    () => imagePipeline.toBuffer({ resolveWithObject: true }),
  );
  if (
    image.info.format !== 'webp'
    || image.info.width === undefined
    || image.info.height === undefined
  ) {
    throw new Error('Image normalization did not produce a valid static WebP');
  }

  const lqipPipeline = oriented.clone()
    .resize(profile.lqip.resize)
    .webp(profile.lqip.webp);
  const lqip = await run(
    lqipPipeline,
    () => lqipPipeline.toBuffer({ resolveWithObject: true }),
  );
  if (
    lqip.info.format !== 'webp'
    || lqip.info.width === undefined
    || lqip.info.height === undefined
    || lqip.info.width > profile.lqip.resize.width
    || lqip.info.height > profile.lqip.resize.height
  ) {
    throw new Error('Image normalization did not produce a valid WebP LQIP');
  }

  const bytes = Buffer.from(image.data);
  const blurDataURL = `data:image/webp;base64,${lqip.data.toString('base64')}`;
  if (blurDataURL.length > profile.blurDataURLMaxLength) {
    throw new Error('Image normalization produced an oversized WebP LQIP');
  }

  return Object.freeze({
    bytes,
    metadata: Object.freeze({
      sha256: createHash('sha256').update(bytes).digest('hex'),
      mimeType: 'image/webp' as const,
      width: image.info.width,
      height: image.info.height,
      byteLength: bytes.byteLength,
      blurDataURL,
    }),
  });
}
