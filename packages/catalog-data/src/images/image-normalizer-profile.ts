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
