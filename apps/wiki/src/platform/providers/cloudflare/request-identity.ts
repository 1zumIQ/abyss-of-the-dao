import 'server-only';

export const WIKI_TRUSTED_CLIENT_IP_HEADER = 'cf-connecting-ip';

export function resolveProviderRequestOrigin(
  _host: string,
  _env: Readonly<Record<string, string | undefined>>,
): string | null {
  return null;
}

export function readProviderDeploymentOrigins(
  _env: Readonly<Record<string, string | undefined>>,
): readonly string[] {
  return [];
}
