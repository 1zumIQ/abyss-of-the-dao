import { defineOperation, failed } from '@daoyuan/cli/operation';
import { wikiVerifyImageCacheContract } from '@daoyuan/ops-cli/contracts/verify';

import { imageCacheOptions, verifyImageCache } from '../../cloudflare/verify-image-cache';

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
