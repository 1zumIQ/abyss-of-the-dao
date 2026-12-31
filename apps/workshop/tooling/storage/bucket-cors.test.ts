import { describe, expect, it, vi, type Mock } from 'vitest';

import { readWranglerSource } from '@daoyuan/workers-builds/wrangler-source';

import {
  decodeMissingWranglerCorsPolicy,
  decodeWranglerCorsList,
  syncBucketCors,
  workshopBucketCorsConfiguration,
  type BucketCorsDependencies,
  type BucketCorsPolicy,
} from './bucket-cors';
import { WORKSHOP_BUCKET_NAMES } from './bucket-names';

const configuration = workshopBucketCorsConfiguration('public', 'preview');

function policy(origins: string | readonly string[]): BucketCorsPolicy {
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
  reads: BucketCorsPolicy[],
): BucketCorsDependencies & { applyPolicy: Mock; log: Mock } {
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
describe('Workshop bucket CORS synchronization', () => {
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
allowed_origins:  https://preview.example.com
allowed_methods:  GET
allowed_headers:  (no headers)
exposed_headers:  ETag, Content-Length
max_age_seconds:  3600
`)).toEqual({
      rules: [{
        allowed: {
          methods: ['GET'],
          origins: ['https://preview.example.com'],
        },
        exposeHeaders: ['ETag', 'Content-Length'],
        maxAgeSeconds: 3600,
      }],
    });
  });

  it('decodes a multi-origin Wrangler rule', () => {
    expect(decodeWranglerCorsList(`
Listing CORS rules for bucket 'example'...
allowed_origins:  https://preview.example.com, http://127.0.0.1:3001
allowed_methods:  GET
`)).toEqual({
      rules: [{
        allowed: {
          methods: ['GET'],
          origins: [
            'https://preview.example.com',
            'http://127.0.0.1:3001',
          ],
        },
      }],
    });
  });

  it.each(['private', 'public'] as const)('lets only the target site read its %s bucket', (scope) => {
    const preview = [
      'https://preview.example.com',
      'http://127.0.0.1:3000',
      'http://127.0.0.1:3001',
      'http://localhost:3001',
    ];
    const production = ['https://daoyuan.mayuworld.com'];
    expect(workshopBucketCorsConfiguration(scope, 'preview')).toEqual({
      bucketName: `daoyuan-workshop-preview-${scope}`, origins: preview, policy: policy(preview), scope, target: 'preview',
    });
    expect(workshopBucketCorsConfiguration(scope, 'production')).toEqual({
      bucketName: `daoyuan-workshop-${scope}`, origins: production, policy: policy(production), scope, target: 'production',
    });
  });

  it.each(['preview', 'production'] as const)('names the buckets the %s Worker binds', (target) => {
    const bindings = readWranglerSource(process.cwd()).env?.[target]?.r2_buckets;
    expect(bindings).toEqual(expect.arrayContaining([
      expect.objectContaining({ binding: 'WORKSHOP_PRIVATE_OBJECTS', bucket_name: WORKSHOP_BUCKET_NAMES.private[target] }),
      expect.objectContaining({ binding: 'WORKSHOP_PUBLIC_OBJECTS', bucket_name: WORKSHOP_BUCKET_NAMES.public[target] }),
    ]));
  });

  it('reports drift without writing during the default dry run', async () => {
    const deps = dependencies([
      policy('https://legacy-preview.example.com'),
    ]);

    await syncBucketCors(configuration, false, deps);

    expect(deps.log).toHaveBeenCalledWith(expect.stringContaining('DRIFT'));
    expect(deps.applyPolicy).not.toHaveBeenCalled();
  });

  it('applies drift and accepts only an exact readback', async () => {
    const desired = policy(configuration.origins);
    const deps = dependencies([
      policy('https://legacy-preview.example.com'),
      desired,
    ]);

    await syncBucketCors(configuration, true, deps);

    expect(deps.applyPolicy).toHaveBeenCalledOnce();
    expect(deps.applyPolicy).toHaveBeenCalledWith(desired);
    expect(deps.log).toHaveBeenCalledWith(expect.stringContaining('VERIFIED'));
  });

  it('fails when the remote readback does not match the desired policy', async () => {
    const stale = policy('https://legacy-preview.example.com');
    const deps = dependencies([stale, stale]);

    await expect(syncBucketCors(configuration, true, deps))
      .rejects.toThrow('readback does not match');
  });

  it('does not rewrite an already converged policy', async () => {
    const deps = dependencies([
      policy(configuration.origins),
    ]);

    await syncBucketCors(configuration, true, deps);

    expect(deps.applyPolicy).not.toHaveBeenCalled();
    expect(deps.log).toHaveBeenCalledWith(expect.stringContaining('CURRENT'));
  });
});
