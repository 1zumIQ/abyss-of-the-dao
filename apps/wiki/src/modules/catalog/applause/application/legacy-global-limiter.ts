export type ApplauseGlobalLimiterEnvironment =
  | 'development'
  | 'preview'
  | 'production';

export const APPLAUSE_LEGACY_GLOBAL_LIMITER_RETIREMENT_SENTINEL =
  'retired:counts-hash-global-limiter:v1' as const;

const APPLAUSE_LEGACY_GLOBAL_LIMITER_RETIREMENT_ERROR =
  'Legacy applause global limiter retirement could not be verified';

export interface ApplauseLegacyGlobalLimiterRetirementRepository {
  set(key: string, value: string): Promise<unknown>;
  get(key: string): Promise<unknown | null>;
  pttl(key: string): Promise<number>;
}

export type ApplauseLegacyGlobalLimiterRetirement = Readonly<{
  key: string;
  value: typeof APPLAUSE_LEGACY_GLOBAL_LIMITER_RETIREMENT_SENTINEL;
  pttl: -1;
}>;

export class ApplauseLegacyGlobalLimiterRetirementError extends Error {
  constructor(cause?: unknown) {
    super(APPLAUSE_LEGACY_GLOBAL_LIMITER_RETIREMENT_ERROR, { cause });
    this.name = 'ApplauseLegacyGlobalLimiterRetirementError';
  }
}

export function getApplauseLegacyGlobalLimiterKey(
  environment: ApplauseGlobalLimiterEnvironment,
  root = 'applause:v2',
): string {
  return `${root}:${environment}:rl:global`;
}

/**
 * Permanently poisons the retired v2 standalone limiter key so an old
 * three-key writer fails closed instead of creating a split limiter model.
 */
export async function retireApplauseLegacyGlobalLimiter(
  repository: ApplauseLegacyGlobalLimiterRetirementRepository,
  environment: ApplauseGlobalLimiterEnvironment,
  root = 'applause:v2',
): Promise<ApplauseLegacyGlobalLimiterRetirement> {
  const key = getApplauseLegacyGlobalLimiterKey(environment, root);

  try {
    // Intentionally omit expiry options: Redis SET removes any existing TTL.
    await repository.set(key, APPLAUSE_LEGACY_GLOBAL_LIMITER_RETIREMENT_SENTINEL);
    const [value, pttl] = await Promise.all([
      repository.get(key),
      repository.pttl(key),
    ]);

    if (
      !z.literal(APPLAUSE_LEGACY_GLOBAL_LIMITER_RETIREMENT_SENTINEL).safeParse(value).success
      || pttl !== -1
    ) {
      throw new ApplauseLegacyGlobalLimiterRetirementError();
    }

    return Object.freeze({
      key,
      value: APPLAUSE_LEGACY_GLOBAL_LIMITER_RETIREMENT_SENTINEL,
      pttl: -1,
    });
  } catch (error) {
    if (error instanceof ApplauseLegacyGlobalLimiterRetirementError) throw error;
    throw new ApplauseLegacyGlobalLimiterRetirementError(error);
  }
}
import { z } from 'zod';
