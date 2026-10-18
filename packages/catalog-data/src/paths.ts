import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const catalogDataPackageRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
);

export const monorepoRoot = path.resolve(catalogDataPackageRoot, '../..');

export function catalogDataPath(...segments: string[]): string {
  return path.join(catalogDataPackageRoot, ...segments);
}
