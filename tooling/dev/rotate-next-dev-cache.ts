import { cp, rename, rm, stat } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const APP_NAMES = ['wiki', 'workshop', 'scripts'] as const;
const ARCHIVE_ROOT = '/tmp';
const repositoryRoot = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const timestamp = new Date().toISOString().replaceAll(/\D/g, '');

function isFileSystemError(error: unknown): error is NodeJS.ErrnoException {
  return error instanceof Error && 'code' in error;
}

async function exists(path: string): Promise<boolean> {
  try {
    await stat(path);
    return true;
  } catch (error) {
    if (isFileSystemError(error) && error.code === 'ENOENT') return false;
    throw error;
  }
}

async function rotateNextDevCache(appName: typeof APP_NAMES[number]): Promise<void> {
  const source = join(repositoryRoot, 'apps', appName, '.next', 'dev');
  if (!await exists(source)) return;

  const archive = join(ARCHIVE_ROOT, `daoyuan-${appName}-next-dev-${timestamp}`);
  try {
    await rename(source, archive);
  } catch (error) {
    if (!isFileSystemError(error) || error.code !== 'EXDEV') throw error;
    await cp(source, archive, { recursive: true, errorOnExist: true, force: false });
    await rm(source, { recursive: true });
  }
  console.log(`[dev:clean] rotated ${source} -> ${archive}`);
}

await Promise.all(APP_NAMES.map(rotateNextDevCache));
