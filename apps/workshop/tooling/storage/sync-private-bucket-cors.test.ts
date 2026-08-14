import { describe, expect, it, vi, type Mock } from 'vitest';

import {
  privateBucketCorsPolicy,
  privateBucketCorsTarget,
  syncPrivateBucketCors,
  type PrivateBucketCorsDependencies,
  type PrivateBucketCorsPolicy,
} from './sync-private-bucket-cors';

function dependencies(
  current: PrivateBucketCorsPolicy,
): PrivateBucketCorsDependencies & { applyPolicy: Mock; log: Mock } {
  return {
    readPolicy: vi.fn(async () => current),
    applyPolicy: vi.fn(),
    log: vi.fn(),
  };
}

describe('Workshop private bucket CORS synchronization', () => {
  it('maps explicit targets to their private bucket and trusted browser origins', () => {
    expect(privateBucketCorsTarget('preview')).toEqual({
      bucketName: 'daoyuan-workshop-preview-private',
      origins: [
        'https://preview.daoyuan.mayuworld.com',
        'http://127.0.0.1:3000',
        'http://127.0.0.1:3001',
        'http://localhost:3001',
      ],
      target: 'preview',
    });
    expect(privateBucketCorsTarget('production')).toEqual({
      bucketName: 'daoyuan-workshop-private',
      origins: ['https://daoyuan.mayuworld.com'],
      target: 'production',
    });
  });

  it('allows only the browser transfer methods, signed upload headers, and ETag', () => {
    expect(privateBucketCorsPolicy('production')).toEqual({
      rules: [{
        allowed: {
          methods: ['GET', 'PUT'],
          origins: ['https://daoyuan.mayuworld.com'],
          headers: ['Content-Type', 'If-None-Match'],
        },
        exposeHeaders: ['ETag'],
      }],
    });
  });

  it('leaves an already converged policy untouched', async () => {
    const deps = dependencies(privateBucketCorsPolicy('preview'));

    await syncPrivateBucketCors('preview', true, deps);

    expect(deps.applyPolicy).not.toHaveBeenCalled();
    expect(deps.log).toHaveBeenCalledWith(expect.stringContaining('CURRENT'));
  });
});
