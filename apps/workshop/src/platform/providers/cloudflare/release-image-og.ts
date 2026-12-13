import 'server-only';

import * as Effect from 'effect/Effect';

import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';

import { env } from 'cloudflare:workers';

import {
  RELEASE_IMAGE_OG_CONTENT_TYPE,
  RELEASE_IMAGE_OG_MAX_BYTES,
  ReleaseImageOgError,
  type ReleaseImageOgDeriver,
} from '@daoyuan/assets/server/release-image-og';
import { MANAGED_IMAGE_OG_PROFILE } from '@daoyuan/content/images';

import { boundedBytes, imageStream } from './image-primitives';

/**
 * The shared OG profile on the Images binding. The caller computes the exact
 * size, so `cover` reproduces the profile's `inside` fit with enlargement and
 * crops only what the height bound cuts off. The caller verifies the result.
 */
export const deriveReleaseImageOg: ReleaseImageOgDeriver = (source, size, { signal }) => runPromise(Effect.gen(function* () {
  signal?.throwIfAborted();
  const output = yield* portStep(() => env.IMAGES
    .input(imageStream(source))
    .transform({ width: size.width, height: size.height, fit: 'cover' })
    .output({ format: RELEASE_IMAGE_OG_CONTENT_TYPE, quality: MANAGED_IMAGE_OG_PROFILE.quality }));
  if (output.contentType() !== RELEASE_IMAGE_OG_CONTENT_TYPE) {
    return yield* Effect.fail(new ReleaseImageOgError('DERIVATIVE_INVALID', 'The image provider returned another media type'));
  }
  return yield* boundedBytes(output.image(), RELEASE_IMAGE_OG_MAX_BYTES);
}), signal === undefined ? {} : { signal });
