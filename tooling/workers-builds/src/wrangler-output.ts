import { randomUUID } from 'node:crypto';
import { readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

/** The structured output one Wrangler command writes, read after the command ran. */
export type WranglerOutputCapture = Readonly<{
  /** Variables the Wrangler command's environment adds; empty when it keeps an inherited destination. */
  environment: Readonly<Record<string, string>>;
  /** The ND-JSON entries Wrangler wrote since the capture began. */
  read(): Promise<string>;
  /** Removes a file the capture owns; an inherited destination stays for Workers Builds. */
  dispose(): Promise<void>;
}>;

const WRANGLER_OUTPUT_FILE = /^wrangler-output-.+\.json$/u;

async function fileNames(directory: string): Promise<ReadonlySet<string>> {
  try {
    return new Set(await readdir(directory));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return new Set();
    throw error;
  }
}

async function contents(path: string): Promise<Buffer> {
  try {
    return await readFile(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return Buffer.alloc(0);
    throw error;
  }
}

/**
 * Captures a deploy's Wrangler output without moving it. Workers Builds
 * attributes a deployed version to its build from the output file Wrangler
 * names itself in `WRANGLER_OUTPUT_FILE_DIRECTORY`; a file the deploy script
 * names, even in that directory, leaves the version without a build. So an
 * inherited path or directory is kept, and only a command outside Workers
 * Builds gets a temporary file. `cwd` is the Wrangler command's working directory.
 */
export async function captureWranglerOutput(
  environment: Readonly<Record<string, string | undefined>>,
  cwd: string,
): Promise<WranglerOutputCapture> {
  const inheritedPath = environment.WRANGLER_OUTPUT_FILE_PATH;
  if (inheritedPath) {
    const path = resolve(cwd, inheritedPath);
    const offset = (await contents(path)).length;
    return {
      environment: {},
      read: async () => (await contents(path)).subarray(offset).toString('utf8'),
      dispose: async () => undefined,
    };
  }
  const inheritedDirectory = environment.WRANGLER_OUTPUT_FILE_DIRECTORY;
  if (inheritedDirectory) {
    const directory = resolve(cwd, inheritedDirectory);
    const existing = await fileNames(directory);
    return {
      environment: {},
      read: async () => {
        // Wrangler's names start with the write time, so name order is write order.
        const written = [...await fileNames(directory)]
          .filter((name) => WRANGLER_OUTPUT_FILE.test(name) && !existing.has(name))
          .sort();
        const files = await Promise.all(written.map((name) => readFile(join(directory, name), 'utf8')));
        return files.map((file) => file.trimEnd()).join('\n');
      },
      dispose: async () => undefined,
    };
  }
  const path = join(tmpdir(), `wrangler-output-${randomUUID()}.json`);
  return {
    environment: { WRANGLER_OUTPUT_FILE_PATH: path },
    read: () => readFile(path, 'utf8'),
    dispose: () => rm(path, { force: true }),
  };
}
