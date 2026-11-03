import { defineOperation, failed } from '@daoyuan/cli/operation';

import { imageCacheOptions, verifyImageCache } from '../../cloudflare/verify-image-cache';
import { wikiVerifyImageCacheContract } from './contract';

export default defineOperation(wikiVerifyImageCacheContract, async (input, context) => {
  const options = await context.steps.run('validate-urls', async () => {
    try {
      return imageCacheOptions({ origin: input.origin, imageUrl: input.imageUrl });
    } catch (error) {
      throw failed(error instanceof Error ? error.message : 'Invalid image cache input');
    }
  });
  const receipt = await context.steps.run('probe-image-cache', () => verifyImageCache(options));
  return receipt.verified
    ? { status: 'passed', data: receipt }
    : { status: 'failed', reason: receipt.error ?? 'Image cache unverified', data: receipt };
});
