import 'server-only';

export const ARTIFACT_REDIS_DEADLINE_MS = 10_000;

export class ArtifactRedisTimeoutError extends Error {
  readonly code = 'WORKSHOP_ARTIFACT_REDIS_TIMEOUT' as const;

  constructor(options?: ErrorOptions) {
    super('Artifact Redis operation timed out', options);
    this.name = 'ArtifactRedisTimeoutError';
  }
}

/** Bounds caller wait time across the Redis SDK's request sequence. */
export async function withArtifactRedisDeadline<Result>(
  operation: Promise<Result>,
): Promise<Result> {
  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timeoutId = setTimeout(
      () => reject(new ArtifactRedisTimeoutError()),
      ARTIFACT_REDIS_DEADLINE_MS,
    );
    timeoutId.unref?.();
  });
  try {
    return await Promise.race([operation, timeout]);
  } catch (error) {
    // The SDK's request signal may expire just before the whole-operation timer.
    if (error instanceof Error && error.name === 'TimeoutError') {
      throw new ArtifactRedisTimeoutError({ cause: error });
    }
    throw error;
  } finally {
    if (timeoutId !== undefined) clearTimeout(timeoutId);
  }
}
