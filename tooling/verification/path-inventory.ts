import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { argv, stdout } from 'node:process';
import { fileURLToPath } from 'node:url';

import { listRepositoryFiles } from './docs/markdown.ts';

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
