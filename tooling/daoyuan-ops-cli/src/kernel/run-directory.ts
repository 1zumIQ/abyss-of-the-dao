import { randomBytes } from 'node:crypto';
import { createWriteStream, type WriteStream } from 'node:fs';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { Transform, type TransformCallback } from 'node:stream';

import * as Effect from 'effect/Effect';

import { redactCliText } from '@daoyuan/cli/failure';
import { portStep } from '@daoyuan/effect-kit/ports';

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
 * Writes redacted text through a fresh temporary name and a rename, so a reader
 * sees either the previous complete file or the new one, never a partial one.
 */
export const writeTextAtomically = Effect.fn('ops-cli.write-text-atomically')(function* (path: string, text: string) {
  const temporary = `${path}.${randomBytes(6).toString('hex')}.tmp`;
  yield* Effect.gen(function* () {
    yield* portStep(() => writeFile(temporary, redactCliText(text), { mode: 0o600, flag: 'wx' }));
    yield* portStep(() => rename(temporary, path));
    // A temporary file that cannot be removed must not hide the write's own failure.
  }).pipe(Effect.onError(() => portStep(() => rm(temporary, { force: true })).pipe(Effect.ignore)));
});

/** {@link writeTextAtomically} for a JSON record. */
export function writeJsonAtomically(path: string, value: unknown): Effect.Effect<void, unknown> {
  return writeTextAtomically(path, `${JSON.stringify(value, null, 2)}\n`);
}

/** A run's `run.json` and `outcome.json`; `null` when the run directory does not exist. */
export const readRunRecords = Effect.fn('ops-cli.read-run-records')(function* (
  repositoryRoot: string,
  environment: Readonly<Record<string, string | undefined>>,
  runId: string,
) {
  if (!/^[\w.-]+$/u.test(runId)) return yield* Effect.fail(new Error(`Invalid run id ${runId}`));
  const path = join(runsRoot(repositoryRoot, environment), runId);
  const read = (name: string) => portStep(() => readFile(join(path, name), 'utf8')).pipe(
    Effect.flatMap((text) => Effect.try({ try: () => JSON.parse(text) as unknown, catch: (cause) => cause })),
    // A run that never wrote this record reads as null; the caller reports it as missing.
    Effect.catchIf((error) => (error as NodeJS.ErrnoException).code === 'ENOENT', () => Effect.succeed(null)),
  );
  const run = yield* read('run.json');
  if (run === null) return null;
  return { path, run, outcome: yield* read(OUTCOME_FILE) } as Readonly<{ path: string; run: unknown; outcome: unknown }>;
});

/** Where run directories live: `DAOYUAN_RUNS_DIR`, else `.daoyuan/runs`. */
function runsRoot(repositoryRoot: string, environment: Readonly<Record<string, string | undefined>>): string {
  return environment.DAOYUAN_RUNS_DIR || join(repositoryRoot, '.daoyuan', 'runs');
}

function createRunId(path: readonly string[], now: Date): string {
  const stamp = now.toISOString().replace(/[-:]/gu, '').replace(/\.\d+Z$/u, 'Z');
  return `${stamp}-${path.join('-')}-${randomBytes(3).toString('hex')}`;
}

export const createRunDirectory = Effect.fn('ops-cli.create-run-directory')(function* (
  options: Readonly<{
    repositoryRoot: string;
    environment: Readonly<Record<string, string | undefined>>;
    path: readonly string[];
    now: Date;
    metadata: Readonly<Record<string, unknown>>;
  }>,
) {
  const id = createRunId(options.path, options.now);
  const path = join(runsRoot(options.repositoryRoot, options.environment), id);
  yield* portStep(() => mkdir(path, { recursive: true, mode: 0o700 }));
  yield* portStep(() => writeFile(join(path, 'run.json'), redactCliText(`${JSON.stringify({ id, ...options.metadata }, null, 2)}\n`)));
  const logFile = join(path, 'output.log');
  const directory: RunDirectory = {
    id,
    path,
    logPath: relative(options.repositoryRoot, logFile),
    log: createWriteStream(logFile, { flags: 'a', mode: 0o600 }),
  };
  return directory;
});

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
