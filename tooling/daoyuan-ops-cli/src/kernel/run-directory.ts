import { randomBytes } from 'node:crypto';
import { createWriteStream, type WriteStream } from 'node:fs';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { Transform, type TransformCallback } from 'node:stream';

import { redactCliText } from '@daoyuan/cli/failure';

/**
 * `.daoyuan/runs/<id>/` holds everything a run produced beyond its envelope:
 * `run.json`, the redacted `output.log`, `outcome.json` (progress at every
 * step boundary, then the final envelope) and the operation's artifacts.
 */
export type RunDirectory = Readonly<{
  id: string;
  path: string;
  /** Repository-relative path of `output.log`. */
  logPath: string;
  log: WriteStream;
}>;

/** Name of the persisted progress/outcome record inside a run directory. */
export const OUTCOME_FILE = 'outcome.json';

/**
 * Writes JSON through a fresh temporary name and a rename, so a reader sees
 * either the previous complete record or the new one, never a partial file.
 */
export async function writeJsonAtomically(path: string, value: unknown): Promise<void> {
  const temporary = `${path}.${randomBytes(6).toString('hex')}.tmp`;
  try {
    await writeFile(temporary, redactCliText(`${JSON.stringify(value, null, 2)}\n`), { mode: 0o600, flag: 'wx' });
    await rename(temporary, path);
  } catch (error) {
    await rm(temporary, { force: true });
    throw error;
  }
}

/** A run's `run.json` and `outcome.json`; `null` when the run directory does not exist. */
export async function readRunRecords(
  repositoryRoot: string,
  environment: Readonly<Record<string, string | undefined>>,
  runId: string,
): Promise<Readonly<{ path: string; run: unknown; outcome: unknown }> | null> {
  if (!/^[\w.-]+$/u.test(runId)) throw new Error(`Invalid run id ${runId}`);
  const path = join(runsRoot(repositoryRoot, environment), runId);
  const read = async (name: string) => {
    try {
      return JSON.parse(await readFile(join(path, name), 'utf8')) as unknown;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw error;
    }
  };
  const run = await read('run.json');
  if (run === null) return null;
  return { path, run, outcome: await read(OUTCOME_FILE) };
}

/** Where run directories live: `DAOYUAN_RUNS_DIR`, else `.daoyuan/runs`. */
export function runsRoot(repositoryRoot: string, environment: Readonly<Record<string, string | undefined>>): string {
  return environment.DAOYUAN_RUNS_DIR || join(repositoryRoot, '.daoyuan', 'runs');
}

function createRunId(path: readonly string[], now: Date): string {
  const stamp = now.toISOString().replace(/[-:]/gu, '').replace(/\.\d+Z$/u, 'Z');
  return `${stamp}-${path.join('-')}-${randomBytes(3).toString('hex')}`;
}

export async function createRunDirectory(
  options: Readonly<{
    repositoryRoot: string;
    environment: Readonly<Record<string, string | undefined>>;
    path: readonly string[];
    now: Date;
    metadata: Readonly<Record<string, unknown>>;
  }>,
): Promise<RunDirectory> {
  const id = createRunId(options.path, options.now);
  const path = join(runsRoot(options.repositoryRoot, options.environment), id);
  await mkdir(path, { recursive: true, mode: 0o700 });
  await writeFile(join(path, 'run.json'), redactCliText(`${JSON.stringify({ id, ...options.metadata }, null, 2)}\n`));
  const logFile = join(path, 'output.log');
  return {
    id,
    path,
    logPath: relative(options.repositoryRoot, logFile),
    log: createWriteStream(logFile, { flags: 'a', mode: 0o600 }),
  };
}

/** Splits a byte stream into lines, redacts each and prefixes its source. */
export function redactingLines(prefix: string): Transform {
  let pending = '';
  return new Transform({
    transform(chunk: Buffer, _encoding, callback: TransformCallback) {
      const lines = (pending + chunk.toString('utf8')).split('\n');
      pending = lines.pop() ?? '';
      callback(null, lines.map((line) => `[${prefix}] ${redactCliText(line)}\n`).join(''));
    },
    flush(callback: TransformCallback) {
      callback(null, pending ? `[${prefix}] ${redactCliText(pending)}\n` : '');
    },
  });
}
