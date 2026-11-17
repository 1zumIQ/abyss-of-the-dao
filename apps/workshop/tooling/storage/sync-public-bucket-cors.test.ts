import { describe, expect, it, vi, type Mock } from 'vitest';

import { decodeMissingWranglerCorsPolicy } from './bucket-cors';
import {
  decodeWranglerCorsList,
  publicBucketCorsTarget,
  syncPublicBucketCors,
  type PublicBucketCorsDependencies,
  type PublicBucketCorsPolicy,
} from './sync-public-bucket-cors';

function policy(origins: string | readonly string[]): PublicBucketCorsPolicy {
  return {
    rules: [{
      allowed: {
        methods: ['GET'],
        origins: typeof origins === 'string' ? [origins] : [...origins],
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

// The DRIFT/CURRENT/VERIFIED log prefixes are this operator CLI's report format, and its
// refusals are plain errors, so the tests pin those phrases.
describe('Workshop public bucket CORS synchronization', () => {
  it('normalizes only Wrangler\'s exact missing-policy response', () => {
    expect(decodeMissingWranglerCorsPolicy(
      '\u001B[31mThe CORS configuration does not exist. [code: 10059]\u001B[0m',
    )).toEqual({ rules: [] });
    expect(decodeMissingWranglerCorsPolicy(
      'The bucket does not exist. [code: 10006]',
    )).toBeUndefined();
  });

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

  it('decodes a multi-origin Wrangler rule', () => {
    expect(decodeWranglerCorsList(`
Listing CORS rules for bucket 'example'...
allowed_origins:  https://preview.daoyuan.mayuworld.com, http://127.0.0.1:3001
allowed_methods:  GET
`)).toEqual({
      rules: [{
        allowed: {
          methods: ['GET'],
          origins: [
            'https://preview.daoyuan.mayuworld.com',
            'http://127.0.0.1:3001',
          ],
        },
      }],
    });
  });

  it('maps every explicit target to its canonical bucket and Workshop origins', () => {
    expect(publicBucketCorsTarget('preview')).toEqual({
      bucketName: 'daoyuan-workshop-preview-public',
      origins: [
        'https://preview.daoyuan.mayuworld.com',
        'http://127.0.0.1:3000',
        'http://127.0.0.1:3001',
        'http://localhost:3001',
      ],
      target: 'preview',
    });
    expect(publicBucketCorsTarget('production')).toEqual({
      bucketName: 'daoyuan-workshop-public',
      origins: ['https://daoyuan.mayuworld.com'],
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
    const desired = policy(publicBucketCorsTarget('preview').origins);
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
      policy(publicBucketCorsTarget('preview').origins),
    ]);

    await syncPublicBucketCors('preview', true, deps);

    expect(deps.applyPolicy).not.toHaveBeenCalled();
    expect(deps.log).toHaveBeenCalledWith(expect.stringContaining('CURRENT'));
  });
});
