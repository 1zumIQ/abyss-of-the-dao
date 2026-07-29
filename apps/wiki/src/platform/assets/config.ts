import { resolveRuntimeEnvironment } from '@daoyuan/schema/runtime-environment';
import { z } from 'zod';

export const ASSET_ORIGIN_VARIABLE = 'DAOYUAN_ASSET_ORIGIN' as const;

const assetOriginSchema = z.string().superRefine((value, context) => {
  if (value.trim() !== value) {
    context.addIssue({ code: 'custom', message: 'Expected a bare origin' });
    return;
  }
  try {
    const url = new URL(value);
    const loopback = url.hostname === '127.0.0.1'
      || url.hostname === 'localhost'
      || url.hostname === '[::1]';
    if (
      url.origin !== value
      || url.username
      || url.password
      || url.pathname !== '/'
      || url.search
      || url.hash
      || (url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback))
    ) {
      context.addIssue({ code: 'custom', message: 'Expected an HTTPS or loopback origin' });
    }
  } catch {
    context.addIssue({ code: 'custom', message: 'Expected a valid URL origin' });
  }
});

export type AssetOriginConfig = Readonly<{
  origin: string | null;
  invalidVariables: readonly (typeof ASSET_ORIGIN_VARIABLE)[];
}>;

export function parseAssetOriginConfig(
  env: Readonly<Record<string, string | undefined>>,
): AssetOriginConfig {
  const environment = resolveRuntimeEnvironment(env).environment;
  const origin = assetOriginSchema.safeParse(env[ASSET_ORIGIN_VARIABLE]);
  const required = environment === 'preview' || environment === 'production';
  return {
    origin: origin.success ? origin.data : null,
    invalidVariables: required && !origin.success ? [ASSET_ORIGIN_VARIABLE] : [],
  };
}

export function projectAssetUrl(url: string, assetOrigin: string | null): string {
  if (!assetOrigin) return url;
  const parsed = new URL(url);
  if (!parsed.pathname.startsWith('/characters/images/v1/')) return url;
  return new URL(`${parsed.pathname}${parsed.search}${parsed.hash}`, assetOrigin).toString();
}
