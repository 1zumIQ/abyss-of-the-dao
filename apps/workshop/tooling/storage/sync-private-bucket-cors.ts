import {
  syncBucketCors,
  workshopBucketCorsOrigins,
  type BucketCorsDependencies,
  type BucketCorsPolicy,
  type BucketCorsSyncResult,
  type BucketCorsTarget,
} from './bucket-cors';
import { WORKSHOP_PRIVATE_BUCKET_NAMES } from './private-bucket-names';
export type PrivateBucketCorsDependencies = BucketCorsDependencies;
export type PrivateBucketCorsPolicy = BucketCorsPolicy;

export function privateBucketCorsTarget(target: BucketCorsTarget) {
  return Object.freeze({
    bucketName: WORKSHOP_PRIVATE_BUCKET_NAMES[target],
    origins: workshopBucketCorsOrigins(target),
    target,
  });
}

export function privateBucketCorsPolicy(
  target: BucketCorsTarget,
): BucketCorsPolicy {
  return {
    rules: [{
      allowed: {
        methods: ['GET'],
        origins: [...workshopBucketCorsOrigins(target)],
      },
    }],
  };
}

export async function syncPrivateBucketCors(
  target: BucketCorsTarget,
  apply: boolean,
  dependencies: BucketCorsDependencies,
): Promise<BucketCorsSyncResult> {
  const selected = privateBucketCorsTarget(target);
  return syncBucketCors({
    ...selected,
    policy: privateBucketCorsPolicy(target),
    scope: 'private',
  }, apply, dependencies);
}
