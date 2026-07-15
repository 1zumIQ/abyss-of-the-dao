import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseApplauseRuntimeConfigSchema } from '../src/server/applause/config-schema';
import { parseDiscordOAuthRuntimeConfigSchema } from '../src/server/auth/config-schema';
import { parseRedisRestConfigSchema } from '../src/server/redis/config-schema';
import { loadProjectRuntimeEnv } from './runtime-env-loader';

export type RuntimeEnvValidationIssue = Readonly<{
  category: 'Auth' | 'Applause' | 'Redis';
  variable: string;
}>;

export function validateRuntimeEnvironment(
  env: Readonly<Record<string, string | undefined>>,
): readonly RuntimeEnvValidationIssue[] {
  const auth = parseDiscordOAuthRuntimeConfigSchema(env);
  const applause = parseApplauseRuntimeConfigSchema(env);
  const redis = parseRedisRestConfigSchema(env);
  return [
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

export function runRuntimeEnvValidation(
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
