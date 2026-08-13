import {
  isDirectExecution,
  runBucketCorsCommand,
  syncBucketCors,
  workshopBucketCorsOrigins,
  type BucketCorsDependencies,
  type BucketCorsPolicy,
  type BucketCorsTarget,
} from './bucket-cors';

export type PrivateBucketCorsDependencies = BucketCorsDependencies;
export type PrivateBucketCorsPolicy = BucketCorsPolicy;
export type PrivateBucketCorsTarget = BucketCorsTarget;

const bucketNames = Object.freeze({
  preview: 'daoyuan-workshop-preview-private',
  production: 'daoyuan-workshop-private',
} as const);

export function privateBucketCorsTarget(target: BucketCorsTarget) {
  return Object.freeze({
    bucketName: bucketNames[target],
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
        methods: ['GET', 'PUT'],
        origins: [...workshopBucketCorsOrigins(target)],
        headers: ['Content-Type', 'If-None-Match'],
      },
      exposeHeaders: ['ETag'],
    }],
  };
}

export async function syncPrivateBucketCors(
  target: BucketCorsTarget,
  apply: boolean,
  dependencies?: BucketCorsDependencies,
): Promise<void> {
  const selected = privateBucketCorsTarget(target);
  await syncBucketCors({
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
