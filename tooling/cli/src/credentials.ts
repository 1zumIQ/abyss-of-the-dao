import { createHash, randomBytes } from 'node:crypto';
import { chmod, mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';

import { z } from 'zod';

import { blocked } from '@daoyuan/cli/operation';
import type { Target } from '@daoyuan/cli/target';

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

async function readCredentialFile(path: string): Promise<CredentialFile> {
  let text: string;
  try {
    if (((await stat(path)).mode & 0o077) !== 0) {
      throw blocked(`Operator credential file ${path} is accessible by other users; run chmod 600 on it`);
    }
    text = await readFile(path, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { version: 1, targets: {} };
    throw error;
  }
  const result = credentialFileSchema.safeParse(JSON.parse(text) as unknown);
  if (!result.success) throw blocked(`Operator credential file ${path} is malformed`);
  return result.data;
}

async function writeCredentialFile(path: string, file: CredentialFile): Promise<void> {
  const directory = dirname(path);
  await mkdir(directory, { recursive: true, mode: 0o700 });
  await chmod(directory, 0o700);
  // A fresh, exclusively created name: an existing file or symlink is never followed.
  const temporary = `${path}.${randomBytes(8).toString('hex')}.tmp`;
  try {
    await writeFile(temporary, `${JSON.stringify(file, null, 2)}\n`, { mode: 0o600, flag: 'wx' });
    await rename(temporary, path);
  } catch (error) {
    await rm(temporary, { force: true });
    throw error;
  }
}

export async function resolveOperatorToken(target: Target, environment: Environment): Promise<ResolvedCredential | null> {
  const fromEnvironment = environment[OPERATOR_TOKEN_VARIABLE];
  if (fromEnvironment) {
    const value = parseOperatorToken(fromEnvironment);
    return { value, source: 'environment', fingerprint: credentialFingerprint(value) };
  }
  const stored = (await readCredentialFile(operatorCredentialPath(environment))).targets[target];
  return stored
    ? { value: stored.token, source: 'file', fingerprint: credentialFingerprint(stored.token) }
    : null;
}

export async function storeOperatorToken(target: Target, token: string, environment: Environment): Promise<string> {
  const path = operatorCredentialPath(environment);
  const file = await readCredentialFile(path);
  await writeCredentialFile(path, {
    version: 1,
    targets: { ...file.targets, [target]: { token: parseOperatorToken(token), savedAt: new Date().toISOString() } },
  });
  return path;
}

/** Removes a target's stored token; returns whether one existed. */
export async function removeOperatorToken(target: Target, environment: Environment): Promise<boolean> {
  const path = operatorCredentialPath(environment);
  const file = await readCredentialFile(path);
  if (!file.targets[target]) return false;
  const targets = { ...file.targets };
  delete targets[target];
  if (Object.keys(targets).length === 0) {
    await rm(path, { force: true });
  } else {
    await writeCredentialFile(path, { version: 1, targets });
  }
  return true;
}
