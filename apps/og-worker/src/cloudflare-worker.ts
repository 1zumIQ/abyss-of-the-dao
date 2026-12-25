import serif from '@fontsource/noto-serif-sc/files/noto-serif-sc-chinese-simplified-700-normal.woff';
import { ImageResponse } from '@vercel/og';
import * as Effect from 'effect/Effect';

import { runPromise } from '@daoyuan/effect-kit/run';
import type { IngressRateLimiter } from '@daoyuan/http/ingress-rate-limit';
import { logServerFailure } from '@daoyuan/monitoring/failure-record';
import { requireRedisRestConfig } from '@daoyuan/redis/config';
import { createUpstashRedisStore } from '@daoyuan/redis/server';
import {
  createOgRenderer,
  createOgResolver,
  createOgSansFonts,
  OG_SERIF_FONT,
  type OgFont,
  type OgImageResponse,
} from '@daoyuan/sharing/og';
import logo from '@daoyuan/sharing/og/logo.png';
import { createRedisShareStore, type ShareStore } from '@daoyuan/sharing/server';

import { loadDrawablePicture } from './cover';
import { createSubjectReads, type SubjectOwners } from './owners';
import { serveOgImage } from './serve';

export type OgWorkerEnvironment = SubjectOwners & Readonly<{
  IMAGES: ImagesBinding;
  SHARE_IMAGE_RATE_LIMITER?: IngressRateLimiter;
  CF_VERSION_METADATA: Readonly<{ id: string }>;
  DAOYUAN_FONT_ORIGIN: string;
  KV_REST_API_URL?: string;
  KV_REST_API_TOKEN?: string;
}>;

const serifFont: OgFont = { name: OG_SERIF_FONT, data: serif, weight: 700, style: 'normal' };

/** The renderer keeps the isolate's fonts, so an isolate has one; its environment never changes. */
let renderer: ReturnType<typeof createOgRenderer> | undefined;

function rendererFor({ DAOYUAN_FONT_ORIGIN, IMAGES }: OgWorkerEnvironment): ReturnType<typeof createOgRenderer> {
  if (renderer) return renderer;
  const loadSansFonts = createOgSansFonts(() => DAOYUAN_FONT_ORIGIN);
  renderer = createOgRenderer({
    ImageResponse: ImageResponse as OgImageResponse,
    logo: `data:image/png;base64,${Buffer.from(logo).toString('base64')}`,
    loadFonts: () => Effect.map(loadSansFonts(), (fonts) => [serifFont, ...fonts]),
    loadPicture: (src) => loadDrawablePicture(src, IMAGES),
  });
  return renderer;
}

/**
 * The isolate's shares, created by the first request that names one. The store
 * keeps the window in which a damaged share is reported once.
 */
let shareStore: ShareStore | undefined;

function shareStoreFor({ KV_REST_API_URL, KV_REST_API_TOKEN }: OgWorkerEnvironment): ShareStore {
  if (shareStore) return shareStore;
  const redis = createUpstashRedisStore({
    ...requireRedisRestConfig({ KV_REST_API_URL, KV_REST_API_TOKEN }),
    failurePhasePrefix: 'og.redis',
    // Automatic pipelining would put commands of separate requests into one fetch.
    enableAutoPipelining: false,
  });
  shareStore = createRedisShareStore(redis, (error, suppressedRecords) => {
    logServerFailure('og', { event: 'og_share_unreadable', operation: 'share_read', stage: 'decode', suppressedRecords }, error);
  });
  return shareStore;
}

export default {
  fetch(request, environment, context) {
    const reads = createSubjectReads(environment, new URL(request.url).origin);
    return runPromise(serveOgImage(request, {
      limiter: environment.SHARE_IMAGE_RATE_LIMITER,
      resolve: createOgResolver({ ...reads, readShare: (id) => shareStoreFor(environment).get(id) }),
      render: rendererFor(environment),
      cache: (caches as CacheStorage & Readonly<{ default: Cache }>).default,
      revision: environment.CF_VERSION_METADATA.id,
      waitUntil: (work) => { context.waitUntil(work); },
    }));
  },
} satisfies ExportedHandler<OgWorkerEnvironment>;
