import { failed } from '@daoyuan/cli/operation';
import * as Effect from 'effect/Effect';
import { portStep } from '@daoyuan/effect-kit/ports';

import { defineOperation } from '../../kernel/operation';
import { verifyImageCacheContract } from './contract';
import { step } from '../../kernel/step';

export default defineOperation(verifyImageCacheContract, Effect.fn('ops-cli.verify.image-cache')(function* (input, context) {
  const imageCache = context.subject.provision;
  const options = yield* step(context, 'validate-urls', Effect.try({
    try: () => imageCache.options({
      origin: input.origin,
      imageUrl: input.imageUrl,
      ...(input.warmSha256 === undefined ? {} : { warmSha256: input.warmSha256 }),
    }),
    catch: (error) => failed(error instanceof Error ? error.message : 'Invalid image cache input'),
  }));
  const receipt = yield* step(context, 'probe-image-cache', portStep(() => imageCache.verify(options)));
  return receipt.verified
    ? { status: 'passed', data: receipt }
    : { status: 'failed', reason: receipt.error ?? 'Image cache unverified', data: receipt };
}));
