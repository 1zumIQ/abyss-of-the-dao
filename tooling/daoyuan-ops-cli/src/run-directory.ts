import { randomBytes } from 'node:crypto';
import { createWriteStream, type WriteStream } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { Transform, type TransformCallback } from 'node:stream';

import { redactCliText } from '@daoyuan/cli/failure';

/**
 * `.daoyuan/runs/<id>/` holds everything a run produced beyond its envelope:
 * `run.json`, the redacted `output.log` and the operation's artifacts.
 */
export type RunDirectory = Readonly<{
  id: string;
  path: string;
  /** Repository-relative path of `output.log`. */
  logPath: string;
  log: WriteStream;
}>;

function runsRoot(repositoryRoot: string, environment: Readonly<Record<string, string | undefined>>): string {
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
