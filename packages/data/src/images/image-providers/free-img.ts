import * as Effect from 'effect/Effect';

import type { ImageProvider } from '../image-provider-contract';

const FREE_IMG_HOSTNAME = 'free-img.400040.xyz';

export const freeImgImageProvider = Object.freeze({
  sourceKind: 'external',
  matches: (sourceUrl: URL) => sourceUrl.hostname === FREE_IMG_HOSTNAME,
  resolveSourceUrl: (sourceUrl: URL) => Effect.succeed(sourceUrl),
}) satisfies ImageProvider;
