import * as Effect from 'effect/Effect';

import type { ImageProvider } from '../image-provider-contract';

export const DAOYUAN_CDN_ORIGIN = 'https://cdn.daoyuan.mayuworld.com';

export const daoyuanCdnImageProvider = Object.freeze({
  sourceKind: 'managed',
  matches: (sourceUrl: URL) => (
    sourceUrl.origin === DAOYUAN_CDN_ORIGIN
    && sourceUrl.username === ''
    && sourceUrl.password === ''
  ),
  resolveSourceUrl: (sourceUrl: URL) => Effect.succeed(sourceUrl),
}) satisfies ImageProvider;
