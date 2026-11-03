import { failed } from '@daoyuan/cli/operation';

import { defineOperation } from '../../kernel/operation';
import { verifyImageCacheContract } from './contract';

export default defineOperation(verifyImageCacheContract, async (input, context) => {
  const imageCache = context.subject.provision;
  const options = await context.steps.run('validate-urls', async () => {
    try {
      return imageCache.options({ origin: input.origin, imageUrl: input.imageUrl });
    } catch (error) {
      throw failed(error instanceof Error ? error.message : 'Invalid image cache input');
    }
  });
  const receipt = await context.steps.run('probe-image-cache', () => imageCache.verify(options));
  return receipt.verified
    ? { status: 'passed', data: receipt }
    : { status: 'failed', reason: receipt.error ?? 'Image cache unverified', data: receipt };
});
