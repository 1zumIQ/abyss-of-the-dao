import {
  isDirectExecution,
  runBucketCorsCommand,
  syncBucketCors,
  workshopBucketCorsOrigins,
  type BucketCorsDependencies,
  type BucketCorsPolicy,
  type BucketCorsSyncResult,
  type BucketCorsTarget,
} from './bucket-cors';
export type PrivateBucketCorsDependencies = BucketCorsDependencies;
export type PrivateBucketCorsPolicy = BucketCorsPolicy;
export type PrivateBucketCorsTarget = BucketCorsTarget;

/** The private bucket each deployment binds as `WORKSHOP_PRIVATE_OBJECTS`. */
export const WORKSHOP_PRIVATE_BUCKET_NAMES = Object.freeze({
  preview: 'daoyuan-workshop-preview-private',
  production: 'daoyuan-workshop-private',
} as const);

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
  dependencies?: BucketCorsDependencies,
): Promise<BucketCorsSyncResult> {
  const selected = privateBucketCorsTarget(target);
  return syncBucketCors({
    ...selected,
    policy: privateBucketCorsPolicy(target),
    scope: 'private',
  }, apply, dependencies);
}

if (isDirectExecution(import.meta.url)) {
  void runBucketCorsCommand(
    'private',
    process.argv.slice(2),
    syncPrivateBucketCors,
  );
}
