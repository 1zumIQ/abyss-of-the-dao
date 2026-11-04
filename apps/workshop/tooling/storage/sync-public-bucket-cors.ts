import {
  decodeWranglerCorsList,
  syncBucketCors,
  workshopBucketCorsOrigins,
  type BucketCorsDependencies,
  type BucketCorsPolicy,
  type BucketCorsSyncResult,
  type BucketCorsTarget,
} from './bucket-cors';

export {
  decodeWranglerCorsList,
  type BucketCorsDependencies as PublicBucketCorsDependencies,
  type BucketCorsPolicy as PublicBucketCorsPolicy,
};

const bucketNames = Object.freeze({
  preview: 'daoyuan-workshop-preview-public',
  production: 'daoyuan-workshop-public',
} as const);

export function publicBucketCorsTarget(target: BucketCorsTarget) {
  return Object.freeze({
    bucketName: bucketNames[target],
    origins: workshopBucketCorsOrigins(target),
    target,
  });
}

export function publicBucketCorsPolicy(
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

export async function syncPublicBucketCors(
  target: BucketCorsTarget,
  apply: boolean,
  dependencies: BucketCorsDependencies,
): Promise<BucketCorsSyncResult> {
  const selected = publicBucketCorsTarget(target);
  return syncBucketCors({
    ...selected,
    policy: publicBucketCorsPolicy(target),
    scope: 'public',
  }, apply, dependencies);
}
