import { rmSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const toolingDirectory = dirname(fileURLToPath(import.meta.url));
const workshopRoot = resolve(toolingDirectory, '../..');
const generatedRoots = Object.freeze([
  'src/app/.well-known/workflow',
  '.next/types',
  '.next/dev/types',
]);

// Vercel WDK owns this ignored source tree. A previous Vercel build must not
// leak its generated HTTP runtime or incompatible route types into a
// Cloudflare Provider build.
for (const generatedRoot of generatedRoots) {
  const target = resolve(workshopRoot, generatedRoot);
  if (relative(workshopRoot, target) !== generatedRoot) {
    throw new Error('Refusing to clean an unexpected generated root');
  }
  rmSync(target, { recursive: true, force: true });
}
