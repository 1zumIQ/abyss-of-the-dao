import { resolveRuntimeEnvironment } from '@daoyuan/schema/runtime-environment';
import { z } from 'zod';

export const ASSET_ORIGIN_VARIABLES = Object.freeze([
  'DAOYUAN_ASSET_ORIGIN',
  'NEXT_PUBLIC_ASSET_CDN_BASE_URL',
] as const);

export type AssetOriginVariable = typeof ASSET_ORIGIN_VARIABLES[number];

const bareHttpOriginSchema = z.string().superRefine((value, context) => {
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

export type OriginConfig = Readonly<{
  origin: string | null;
  invalidVariables: readonly string[];
}>;

export function parseBareHttpOriginConfig(
  env: Readonly<Record<string, string | undefined>>,
  variable: string,
): OriginConfig {
  const environment = resolveRuntimeEnvironment(env).environment;
  const origin = bareHttpOriginSchema.safeParse(env[variable]);
  const required = environment === 'preview' || environment === 'production';
  return {
    origin: origin.success ? origin.data : null,
    invalidVariables: required && !origin.success ? [variable] : [],
  };
}

export function parseAssetOriginConfig(
  env: Readonly<Record<string, string | undefined>>,
  variable: AssetOriginVariable,
): OriginConfig {
  return parseBareHttpOriginConfig(env, variable);
}

export function projectAssetUrl(url: string, assetOrigin: string | null): string {
  if (!assetOrigin) return url;
  const parsed = new URL(url);
  if (!parsed.pathname.startsWith('/characters/images/v1/')) return url;
  return new URL(`${parsed.pathname}${parsed.search}${parsed.hash}`, assetOrigin).toString();
}
