import { createHash, randomBytes } from 'node:crypto';
import { chmod, mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';

import * as Effect from 'effect/Effect';
import * as z from 'zod';

import { portStep, promiseFunction } from '@daoyuan/effect-kit/ports';

import { blocked } from '@daoyuan/cli/operation';
import { readOptionalEnvironmentFile, type Target } from '@daoyuan/cli/target';

/**
 * Operator bearer credentials. The process environment always wins, so CD
 * injects secrets without local state; agents store one token per target in
 * a user-private file outside the repository.
 */
export const OPERATOR_TOKEN_VARIABLE = 'DAOYUAN_WORKSHOP_OPERATOR_TOKEN';

const tokenSchema = z.string().regex(/^[\x21-\x7e]{32,4096}$/u);
const storedCredentialSchema = z.strictObject({
  token: tokenSchema,
  savedAt: z.iso.datetime(),
});
const credentialFileSchema = z.strictObject({
  version: z.literal(1),
  targets: z.strictObject({
    preview: storedCredentialSchema.optional(),
    production: storedCredentialSchema.optional(),
  }),
});
type CredentialFile = z.infer<typeof credentialFileSchema>;
type Environment = Readonly<Record<string, string | undefined>>;

export type ResolvedCredential = Readonly<{
  value: string;
  source: 'environment' | 'file';
  /** First 12 hex digits of the token's SHA-256; safe to report. */
  fingerprint: string;
}>;

export function credentialFingerprint(value: string): string {
  return createHash('sha256').update(value).digest('hex').slice(0, 12);
}

export function operatorCredentialPath(environment: Environment): string {
  const configRoot = environment.XDG_CONFIG_HOME || join(environment.HOME || homedir(), '.config');
  return join(configRoot, 'daoyuan', 'credentials.json');
}

export function parseOperatorToken(value: string): string {
  const result = tokenSchema.safeParse(value);
  if (!result.success) {
    throw blocked('Operator token must be 32 to 4096 printable characters without whitespace');
  }
  return result.data;
}

function isMissingFile(error: unknown): boolean {
  return (error as NodeJS.ErrnoException | undefined)?.code === 'ENOENT';
}

const readCredentialFile = Effect.fn('cli.credentials.read-file')(function* (path: string) {
  const text = yield* portStep(() => stat(path)).pipe(
    Effect.flatMap((stats) => ((stats.mode & 0o077) !== 0
      ? Effect.fail(blocked(`Operator credential file ${path} is accessible by other users; run chmod 600 on it`))
      : portStep(() => readFile(path, 'utf8')))),
    Effect.map((value): string | null => value),
    // A missing file is the empty store: no target has a token yet.
    Effect.catchIf(isMissingFile, () => Effect.succeed(null)),
  );
  if (text === null) {
    const empty: CredentialFile = { version: 1, targets: {} };
    return empty;
  }
  const parsed = yield* Effect.try({ try: () => JSON.parse(text) as unknown, catch: (cause) => cause });
  const result = credentialFileSchema.safeParse(parsed);
  if (!result.success) return yield* Effect.fail(blocked(`Operator credential file ${path} is malformed`));
  return result.data;
});

const writeCredentialFile = Effect.fn('cli.credentials.write-file')(function* (path: string, file: CredentialFile) {
  const directory = dirname(path);
  yield* portStep(() => mkdir(directory, { recursive: true, mode: 0o700 }));
  yield* portStep(() => chmod(directory, 0o700));
  // A fresh, exclusively created name: an existing file or symlink is never followed.
  const temporary = `${path}.${randomBytes(8).toString('hex')}.tmp`;
  yield* portStep(() => writeFile(temporary, `${JSON.stringify(file, null, 2)}\n`, { mode: 0o600, flag: 'wx' })).pipe(
    Effect.andThen(portStep(() => rename(temporary, path))),
    Effect.catch((error) => portStep(() => rm(temporary, { force: true })).pipe(Effect.andThen(Effect.fail(error)))),
  );
});

const resolveOperatorTokenEffect = Effect.fn('cli.credentials.resolve-token')(function* (
  target: Target,
  environment: Environment,
  repositoryRoot?: string,
) {
  const name = target === 'production' ? 'DAOYUAN_WORKSHOP_PRODUCTION_OPERATOR_TOKEN' : 'DAOYUAN_WORKSHOP_PREVIEW_OPERATOR_TOKEN';
  const select = (values: Environment) => values[name] || values[OPERATOR_TOKEN_VARIABLE];
  const fromEnvironment = select(environment)
    || (repositoryRoot && select((yield* readOptionalEnvironmentFile(join(repositoryRoot, '.env'))) ?? {}));
  if (fromEnvironment) {
    const value = yield* Effect.try({ try: () => parseOperatorToken(fromEnvironment), catch: (cause) => cause });
    const credential: ResolvedCredential = { value, source: 'environment', fingerprint: credentialFingerprint(value) };
    return credential;
  }
  const stored = (yield* readCredentialFile(operatorCredentialPath(environment))).targets[target];
  const credential: ResolvedCredential | null = stored
    ? { value: stored.token, source: 'file', fingerprint: credentialFingerprint(stored.token) }
    : null;
  return credential;
});

export const resolveOperatorToken: (target: Target, environment: Environment, repositoryRoot?: string) => Promise<ResolvedCredential | null> = promiseFunction(resolveOperatorTokenEffect);

export const storeOperatorToken: (target: Target, token: string, environment: Environment) => Promise<string> = promiseFunction(
  Effect.fn('cli.credentials.store-token')(function* (target: Target, token: string, environment: Environment) {
    const path = operatorCredentialPath(environment);
    const file = yield* readCredentialFile(path);
    const parsed = yield* Effect.try({ try: () => parseOperatorToken(token), catch: (cause) => cause });
    yield* writeCredentialFile(path, {
      version: 1,
      targets: { ...file.targets, [target]: { token: parsed, savedAt: new Date().toISOString() } },
    });
    return path;
  }),
);

/** Removes a target's stored token; returns whether one existed. */
export const removeOperatorToken: (target: Target, environment: Environment) => Promise<boolean> = promiseFunction(
  Effect.fn('cli.credentials.remove-token')(function* (target: Target, environment: Environment) {
    const path = operatorCredentialPath(environment);
    const file = yield* readCredentialFile(path);
    if (!file.targets[target]) return false;
    const targets = { ...file.targets };
    delete targets[target];
    if (Object.keys(targets).length === 0) {
      yield* portStep(() => rm(path, { force: true }));
    } else {
      yield* writeCredentialFile(path, { version: 1, targets });
    }
    return true;
  }),
);
