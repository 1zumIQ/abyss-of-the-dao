import { resolveRuntimeEnvironment } from '@daoyuan/schema/runtime-environment';
import { parseHttpsOrLoopbackOrigin } from '@daoyuan/schema/origin';

type OriginConfig = Readonly<{
  origin: string | null;
  invalidVariables: readonly string[];
}>;

export function parseBareHttpOriginConfig(
  env: Readonly<Record<string, string | undefined>>,
  variable: string,
): OriginConfig {
  const environment = resolveRuntimeEnvironment(env).environment;
  const origin = parseHttpsOrLoopbackOrigin(env[variable])?.origin ?? null;
  const required = environment === 'preview' || environment === 'production';
  return {
    origin,
    invalidVariables: required && origin === null ? [variable] : [],
  };
}
