import { z } from 'zod';

export const platformProviderSchema = z.enum([
  'cloudflare',
  'vercel',
]);

export type PlatformProvider = z.infer<typeof platformProviderSchema>;

export type PlatformProviderVariable =
  | 'DAOYUAN_WIKI_PLATFORM_PROVIDER'
  | 'DAOYUAN_WORKSHOP_PLATFORM_PROVIDER';

/**
 * Resolve the build-time platform selection. The choice is explicit and
 * fails closed: an unset, empty, or unsupported value throws instead of
 * falling back to any default provider.
 */
export function resolvePlatformProvider(
  env: Readonly<Record<string, string | undefined>>,
  variable: PlatformProviderVariable,
): PlatformProvider {
  const parsed = platformProviderSchema.safeParse(env[variable]);
  if (!parsed.success) {
    throw new Error(`Invalid platform selection: ${variable}`);
  }
  return parsed.data;
}
