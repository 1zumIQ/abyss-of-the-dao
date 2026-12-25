import { constants, existsSync, readFileSync } from 'node:fs';
import { access, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

import { parse } from 'dotenv';
import * as Effect from 'effect/Effect';
import * as z from 'zod';

import { portStep, promiseFunction } from '@daoyuan/effect-kit/ports';

import { safeFailureCode, SYSTEM_ERROR_CODE } from '@daoyuan/cli/failure';
import { blocked } from '@daoyuan/cli/operation';
import { parseHttpsOrigin } from '@daoyuan/schema/origin';

/**
 * Deployment targets and where their configuration lives. Operations resolve
 * origins and environment files here instead of reading the working directory,
 * so every caller addresses the same files for the same target.
 */
export const targetSchema = z.enum(['preview', 'production']).describe('Deployment target');
export type Target = z.infer<typeof targetSchema>;

/** One exact HTTPS origin; a malformed value is an issue, never a thrown `URL` error that hides its variable. */
export const httpsOriginSchema = z.string().refine((value) => parseHttpsOrigin(value) !== null, 'Expected one HTTPS origin');

const previewFile = resolve(import.meta.dirname, '../../../.env.preview-origins');

/** Load private origins only when a Preview operation needs them. */
export function previewOrigin(name: 'DAOYUAN_PREVIEW_ORIGIN' | 'DAOYUAN_PREVIEW_SCRIPTS_ORIGIN' = 'DAOYUAN_PREVIEW_ORIGIN'): string {
  const value = process.env[name] ?? (existsSync(previewFile) ? parse(readFileSync(previewFile))[name] : undefined);
  const parsed = httpsOriginSchema.safeParse(value);
  if (!parsed.success || parsed.data === TARGET_SITE_ORIGINS.production) {
    throw new Error(`Set ${name} to the Preview HTTPS origin in .env.preview-origins or the environment.`);
  }
  return parsed.data;
}

export const TARGET_SITE_ORIGINS: Readonly<Record<Target, string>> = {
  get preview() { return previewOrigin(); },
  production: 'https://daoyuan.mayuworld.com',
};

/** The site's host for one target, as firewall expressions name it. */
export function targetSiteHost(target: Target): string {
  return new URL(TARGET_SITE_ORIGINS[target]).hostname;
}

/**
 * A deployment input with missing or invalid variables. It names variables
 * only, never values, so a command can report them.
 */
export class InvalidDeploymentInputError extends Error {
  readonly variables: readonly string[];

  constructor(subject: string, variables: readonly string[], options?: ErrorOptions) {
    const names = [...new Set(variables)];
    super(`Invalid ${subject} deployment input:\n${names.map((name) => `- ${name}`).join('\n')}`, options);
    this.name = 'InvalidDeploymentInputError';
    this.variables = names;
  }
}

/** The variables a failed input schema rejects, including the ones it does not know. */
export function invalidInputVariables(error: z.ZodError): readonly string[] {
  return error.issues.flatMap((issue) => (
    issue.code === 'unrecognized_keys' ? issue.keys : [String(issue.path[0] ?? 'input')]
  ));
}

export type TargetEnvironmentKind = 'cloudflare' | 'database';

type Environment = Readonly<Record<string, string | undefined>>;

/** `<workspace>/.env.<kind>.<target>`, the local operator file for one target. */
export function targetEnvironmentFile(workspaceRoot: string, kind: TargetEnvironmentKind, target: Target): string {
  return resolve(workspaceRoot, `.env.${kind}.${target}`);
}

/**
 * The repository-relative name of a target environment file, for `missing`
 * entries and messages. `workspace` is the operation's `runtime.workspace`.
 */
export function targetEnvironmentFileName(workspace: string, kind: TargetEnvironmentKind, target: Target): string {
  return `${workspace}/.env.${kind}.${target}`;
}

export type RequiredTargetEnvironmentFile = Readonly<{
  /** Absolute workspace root the file is resolved from. */
  workspaceRoot: string;
  /** Repository-relative workspace, reported in `missing`. */
  workspace: string;
  kind: TargetEnvironmentKind;
  target: Target;
  /**
   * An environment variable that, when set, names the file instead
   * (relative to the workspace root); it is then reported in `missing`.
   */
  override?: Readonly<{ name: string; environment: Environment }>;
}>;

/**
 * The absolute path of a readable target environment file. A missing or
 * unreadable file blocks the operation with its repository-relative name (or
 * the override variable), never its contents. Only a file that does not exist
 * is listed as `missing`; one that cannot be read names the system error.
 */
export const requireTargetEnvironmentFile: (options: RequiredTargetEnvironmentFile) => Promise<string> = promiseFunction(
  Effect.fn('cli.target.require-environment-file')(function* (options: RequiredTargetEnvironmentFile) {
    const configured = options.override ? options.override.environment[options.override.name] : undefined;
    const path = configured
      ? resolve(options.workspaceRoot, configured)
      : targetEnvironmentFile(options.workspaceRoot, options.kind, options.target);
    const name = configured ? options.override!.name : targetEnvironmentFileName(options.workspace, options.kind, options.target);
    const file = configured ? `The file ${name} names` : name;
    yield* portStep(() => access(path, constants.R_OK)).pipe(Effect.mapError((error) => {
      const code = safeFailureCode(error, SYSTEM_ERROR_CODE, 'unknown error');
      return code === 'ENOENT'
        ? blocked(`${file} is missing`, { missing: [name] })
        : blocked(`${file} cannot be read (${code})`);
    }));
    return path;
  }),
);

/** Parses a target environment file without exporting it into `process.env`. */
export const readTargetEnvironmentFile: (
  workspaceRoot: string,
  kind: TargetEnvironmentKind,
  target: Target,
) => Promise<Readonly<Record<string, string>> | null> = promiseFunction(
  (workspaceRoot: string, kind: TargetEnvironmentKind, target: Target) => readOptionalEnvironmentFile(
    targetEnvironmentFile(workspaceRoot, kind, target),
  ),
);

/** The parsed dotenv file at `path`, or null when there is none. */
export function readOptionalEnvironmentFile(path: string): Effect.Effect<Readonly<Record<string, string>> | null, unknown> {
  return portStep(() => readFile(path, 'utf8')).pipe(
    Effect.map((text): Readonly<Record<string, string>> | null => parse(text)),
    // A missing file is optional configuration, reported as null.
    Effect.catchIf((error) => (error as NodeJS.ErrnoException | undefined)?.code === 'ENOENT', () => Effect.succeed(null)),
  );
}

/** The `--zone-id` flag of zone-scoped operations. */
export const zoneIdSchema = z.string().min(1).optional().describe('Cloudflare zone ID (default CLOUDFLARE_ZONE_ID)');

/** The Cloudflare zone for zone-scoped operations: the explicit value, else `CLOUDFLARE_ZONE_ID`. */
export function resolveCloudflareZoneId(zoneId: string | undefined, environment: Environment): string | null {
  return zoneId?.trim() || environment.CLOUDFLARE_ZONE_ID?.trim() || null;
}

/** {@link resolveCloudflareZoneId}, blocking the operation when neither is set. */
export function requireCloudflareZoneId(zoneId: string | undefined, environment: Environment): string {
  const zone = resolveCloudflareZoneId(zoneId, environment);
  if (!zone) throw blocked('This operation requires --zone-id or CLOUDFLARE_ZONE_ID', { missing: ['CLOUDFLARE_ZONE_ID'] });
  return zone;
}

export const CLOUDFLARE_ACCOUNT_CREDENTIAL_NAMES = ['CLOUDFLARE_ACCOUNT_ID', 'CLOUDFLARE_API_TOKEN'] as const;

export const cloudflareAccountIdSchema = z.string().regex(/^[0-9a-f]{32}$/u);

export type CloudflareAccountCredentials = Readonly<{ accountId: string; apiToken: string }>;

/** Workers Builds requires a user-scoped token; account-scoped tokens are unsupported. */
export const resolveCloudflareBuildsApiToken: (repositoryRoot: string, environment: Environment) => Promise<string> = promiseFunction(
  Effect.fn('cli.target.resolve-builds-api-token')(function* (repositoryRoot: string, environment: Environment) {
    const name = 'DAOYUAN_CLOUDFLARE_BUILDS_API_TOKEN';
    const token = environment[name]
      ?? (yield* readOptionalEnvironmentFile(resolve(repositoryRoot, '.env')))?.[name];
    if (!token?.trim()) {
      return yield* Effect.fail(blocked(`${name} requires a user-scoped Workers Builds API token in the environment or repository-root .env`, { missing: [name] }));
    }
    return token;
  }),
);

const cloudflareAccountCredentialSchemas = {
  CLOUDFLARE_ACCOUNT_ID: cloudflareAccountIdSchema,
  CLOUDFLARE_API_TOKEN: z.string().min(1),
} as const;

/**
 * One Cloudflare account's credentials: each variable from the operation
 * environment, else from `file` (a parsed target environment file). A missing
 * or malformed value blocks the operation naming only the variables;
 * `source` describes where they were looked for.
 */
export function resolveCloudflareAccountCredentials(
  environment: Environment,
  file: Readonly<Record<string, string | undefined>> | null,
  source: string,
): CloudflareAccountCredentials {
  const values = Object.fromEntries(CLOUDFLARE_ACCOUNT_CREDENTIAL_NAMES.map((name) => (
    [name, environment[name] || file?.[name] || undefined]
  ))) as Record<typeof CLOUDFLARE_ACCOUNT_CREDENTIAL_NAMES[number], string | undefined>;
  const missing = CLOUDFLARE_ACCOUNT_CREDENTIAL_NAMES.filter((name) => (
    !cloudflareAccountCredentialSchemas[name].safeParse(values[name]).success
  ));
  if (missing.length > 0) {
    throw blocked(`Cloudflare account credentials are missing or invalid in the environment or ${source}`, { missing });
  }
  return { accountId: values.CLOUDFLARE_ACCOUNT_ID!, apiToken: values.CLOUDFLARE_API_TOKEN! };
}

/** {@link resolveCloudflareAccountCredentials} over the workspace's own `.env.cloudflare.<target>`. */
export const readCloudflareAccountCredentials = Effect.fn('cli.target.read-account-credentials')(function* ({
  repositoryRoot, workspace, target, environment,
}: Readonly<{
  repositoryRoot: string;
  /** Repository-relative workspace the file belongs to. */
  workspace: string;
  target: Target;
  environment: Environment;
}>): Effect.fn.Return<CloudflareAccountCredentials, unknown> {
  const file = yield* readOptionalEnvironmentFile(targetEnvironmentFile(resolve(repositoryRoot, workspace), 'cloudflare', target));
  return yield* Effect.try({
    try: () => resolveCloudflareAccountCredentials(environment, file, targetEnvironmentFileName(workspace, 'cloudflare', target)),
    catch: (error) => error,
  });
});
