import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { argv, stdout } from 'node:process';
import { fileURLToPath } from 'node:url';

/**
 * Some repository checks read which paths exist, not what the files say: a
 * Markdown link names a file, and a Turbo task's resolved inputs list every
 * file its globs match. Turbo hashes file contents, so those tasks hash this
 * digest of the repository's path list through their `env` instead of every
 * file. A file that is added, removed or renamed changes it; an edit does not.
 */
export const pathInventoryVariable = 'DAOYUAN_PATH_INVENTORY';

/** The command that prints the digest, for a Turbo run that does not set it. */
export const pathInventoryCommand = 'node tooling/verification/path-inventory.ts';

/**
 * Every tracked or new, unignored file of the working tree, once each: an
 * unresolved merge indexes a path several times. Ignored local files never
 * satisfy a reference.
 */
export function listRepositoryFiles(root: string): string[] {
  const listed = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  }).split('\0');
  return [...new Set(listed)].filter((file) => file !== '' && existsSync(resolve(root, file)));
}

/** A digest of every tracked or new, unignored path, as the repository checks list them. */
export function pathInventory(root: string): string {
  return createHash('sha256').update(listRepositoryFiles(root).sort().join('\0')).digest('hex');
}

/** The environment for a Turbo run of tasks that may hash the path inventory. */
export function withPathInventory(root: string, env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  return { ...env, [pathInventoryVariable]: pathInventory(root) };
}

if (argv[1] === fileURLToPath(import.meta.url)) {
  stdout.write(pathInventory(resolve(import.meta.dirname, '../..')));
}
