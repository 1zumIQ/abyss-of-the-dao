import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseConsumerSubjectRuntimeConfigSchema } from '@daoyuan/auth/consumer-subject/config';
import { resolvePlatformProvider } from '@daoyuan/schema/platform-provider';
import {
  parseDiscordOAuthRuntimeConfigSchema,
} from '@daoyuan/auth/wiki/config';
import { parseCloudflareWebAnalyticsConfig } from '@/platform/analytics/config';
import { parseAssetOriginConfig } from '@/platform/assets/config';
import { parseFontOriginConfig } from '@/platform/fonts/config';
import { parseRedisRestConfigSchema } from '@daoyuan/redis/config';
import { loadProjectRuntimeEnv } from './runtime-env-loader';

export type RuntimeEnvValidationIssue = Readonly<{
  category: 'Analytics' | 'Assets' | 'Auth' | 'Applause' | 'Fonts' | 'Redis';
  variable: string;
}>;

export function validateRuntimeEnvironment(
  env: Readonly<Record<string, string | undefined>>,
): readonly RuntimeEnvValidationIssue[] {
  const provider = resolvePlatformProvider(env, 'DAOYUAN_WIKI_PLATFORM_PROVIDER');
  const auth = parseDiscordOAuthRuntimeConfigSchema(env);
  const analytics = provider === 'cloudflare'
    ? parseCloudflareWebAnalyticsConfig(env)
    : { invalidVariables: [] };
  const assets = parseAssetOriginConfig(
    env,
    provider === 'cloudflare'
      ? 'DAOYUAN_ASSET_ORIGIN'
      : 'NEXT_PUBLIC_ASSET_CDN_BASE_URL',
  );
  const fonts = parseFontOriginConfig(
    env,
    provider === 'cloudflare'
      ? 'DAOYUAN_FONT_ORIGIN'
      : 'NEXT_PUBLIC_FONT_CDN_BASE_URL',
  );
  const applause = parseConsumerSubjectRuntimeConfigSchema(env);
  const redis = parseRedisRestConfigSchema(env);
  return [
    ...analytics.invalidVariables.map((variable) => ({
      category: 'Analytics' as const,
      variable,
    })),
    ...assets.invalidVariables.map((variable) => ({
      category: 'Assets' as const,
      variable,
    })),
    ...fonts.invalidVariables.map((variable) => ({
      category: 'Fonts' as const,
      variable,
    })),
    ...auth.invalidVariables.map((variable) => ({ category: 'Auth' as const, variable })),
    ...applause.invalidVariables.map((variable) => ({ category: 'Applause' as const, variable })),
    ...redis.invalidVariables.map((variable) => ({ category: 'Redis' as const, variable })),
  ];
}

export function formatRuntimeEnvValidationFailure(
  issues: readonly RuntimeEnvValidationIssue[],
): string {
  return [
    'Runtime environment validation failed:',
    ...issues.map(({ category, variable }) => `- [${category}] ${variable}`),
  ].join('\n');
}

function runRuntimeEnvValidation(
  env: Readonly<Record<string, string | undefined>> = process.env,
): boolean {
  const issues = validateRuntimeEnvironment(env);
  if (issues.length > 0) {
    console.error(formatRuntimeEnvValidationFailure(issues));
    return false;
  }
  console.log('Runtime environment validation passed.');
  return true;
}

function main(): void {
  loadProjectRuntimeEnv('production-build');
  if (!runRuntimeEnvValidation()) process.exitCode = 1;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
