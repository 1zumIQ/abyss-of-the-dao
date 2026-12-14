import { resolve } from 'node:path';

import { pathInventory, pathInventoryCommand, pathInventoryVariable } from '../../path-inventory.ts';

const root = resolve(import.meta.dirname, '../../../..');

/**
 * Turbo keys these suites on the path inventory instead of every file, so a
 * pass it caches must describe this checkout's paths. Turbo sets `TURBO_HASH`
 * for the tasks it runs; a direct Vitest run caches nothing.
 */
export default function verifyPathInventory(): void {
  if (process.env.TURBO_HASH === undefined) return;
  if (process.env[pathInventoryVariable] === pathInventory(root)) return;
  throw new Error(`${pathInventoryVariable} does not describe this checkout's paths, so Turbo would cache this suite `
    + `under the wrong key. Run it through \`pnpm check:test\`, or set ${pathInventoryVariable}=$(${pathInventoryCommand}).`);
}
