type PlatformProviderVariable =
  | 'DAOYUAN_WIKI_PLATFORM_PROVIDER'
  | 'DAOYUAN_WORKSHOP_PLATFORM_PROVIDER';

/**
 * Cloudflare is the only platform Wiki and Workshop build for. The selection
 * stays explicit and fails closed: an unset, empty or other value throws.
 */
export function assertCloudflarePlatform(
  env: Readonly<Record<string, string | undefined>>,
  variable: PlatformProviderVariable,
): void {
  if (env[variable] !== 'cloudflare') throw new Error(`Invalid platform selection: ${variable}`);
}
