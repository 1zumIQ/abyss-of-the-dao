import { describe, expect, it, vi, type Mock } from 'vitest';

import {
  decodeWranglerCorsList,
  publicBucketCorsTarget,
  syncPublicBucketCors,
  type PublicBucketCorsDependencies,
  type PublicBucketCorsPolicy,
} from './sync-public-bucket-cors';

function policy(origin: string): PublicBucketCorsPolicy {
  return {
    rules: [{
      allowed: {
        methods: ['GET'],
        origins: [origin],
      },
    }],
  };
}

function dependencies(
  reads: PublicBucketCorsPolicy[],
): PublicBucketCorsDependencies & { applyPolicy: Mock; log: Mock } {
  return {
    readPolicy: vi.fn(async () => {
      const value = reads.shift();
      if (!value) throw new Error('Unexpected CORS policy read');
      return value;
    }),
    applyPolicy: vi.fn(),
    log: vi.fn(),
  };
}

describe('Workshop public bucket CORS synchronization', () => {
  it('decodes Wrangler list output into the provider contract', () => {
    expect(decodeWranglerCorsList(`
Listing CORS rules for bucket 'example'...
allowed_origins:  https://preview.daoyuan.mayuworld.com
allowed_methods:  GET
allowed_headers:  (no headers)
exposed_headers:  ETag, Content-Length
max_age_seconds:  3600
`)).toEqual({
      rules: [{
        allowed: {
          methods: ['GET'],
          origins: ['https://preview.daoyuan.mayuworld.com'],
        },
        exposeHeaders: ['ETag', 'Content-Length'],
        maxAgeSeconds: 3600,
      }],
    });
  });

  it('maps every explicit target to its canonical bucket and Workshop origin', () => {
    expect(publicBucketCorsTarget('preview')).toEqual({
      bucketName: 'daoyuan-workshop-preview-public',
      origin: 'https://preview.daoyuan.mayuworld.com',
      target: 'preview',
    });
    expect(publicBucketCorsTarget('production')).toEqual({
      bucketName: 'daoyuan-workshop-public',
      origin: 'https://daoyuan.mayuworld.com',
      target: 'production',
    });
  });

  it('reports drift without writing during the default dry run', async () => {
    const deps = dependencies([
      policy('https://preview.cf.daoyuan.mayuworld.com'),
    ]);

    await syncPublicBucketCors('preview', false, deps);

    expect(deps.log).toHaveBeenCalledWith(expect.stringContaining('DRIFT'));
    expect(deps.applyPolicy).not.toHaveBeenCalled();
  });

  it('applies drift and accepts only an exact readback', async () => {
    const desired = policy('https://preview.daoyuan.mayuworld.com');
    const deps = dependencies([
      policy('https://preview.cf.daoyuan.mayuworld.com'),
      desired,
    ]);

    await syncPublicBucketCors('preview', true, deps);

    expect(deps.applyPolicy).toHaveBeenCalledOnce();
    expect(deps.applyPolicy).toHaveBeenCalledWith(desired);
    expect(deps.log).toHaveBeenCalledWith(expect.stringContaining('VERIFIED'));
  });

  it('fails when the remote readback does not match the desired policy', async () => {
    const stale = policy('https://preview.cf.daoyuan.mayuworld.com');
    const deps = dependencies([stale, stale]);

    await expect(syncPublicBucketCors('preview', true, deps))
      .rejects.toThrow('readback does not match');
  });

  it('does not rewrite an already converged policy', async () => {
    const deps = dependencies([
      policy('https://preview.daoyuan.mayuworld.com'),
    ]);

    await syncPublicBucketCors('preview', true, deps);

    expect(deps.applyPolicy).not.toHaveBeenCalled();
    expect(deps.log).toHaveBeenCalledWith(expect.stringContaining('CURRENT'));
  });
});
