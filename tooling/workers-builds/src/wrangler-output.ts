import { randomUUID } from 'node:crypto';
import { readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import * as Effect from 'effect/Effect';
import * as z from 'zod';

import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';

/** The structured output one Wrangler command writes, read after the command ran. */
export type WranglerOutputCapture = Readonly<{
  /** Variables the Wrangler command's environment adds; empty when it keeps an inherited destination. */
  environment: Readonly<Record<string, string>>;
  /** The ND-JSON entries Wrangler wrote since the capture began. */
  read(): Promise<string>;
  /** Removes a file the capture owns; an inherited destination stays for Workers Builds. */
  dispose(): Promise<void>;
}>;

/** The newest record of Wrangler's ND-JSON output that satisfies `schema`, or null. */
export function newestWranglerRecord<Schema extends z.ZodType>(output: string, schema: Schema): z.output<Schema> | null {
  for (const line of output.trim().split('\n').reverse()) {
    // Joined output files and appended runs can leave blank lines between records.
    if (line.trim() === '') continue;
    const result = schema.safeParse(JSON.parse(line) as unknown);
    if (result.success) return result.data;
  }
  return null;
}

const deployRecordSchema = z.object({ type: z.literal('deploy'), version_id: z.uuid() });

/** The Worker version a deploy published, which its Sentry reporter uses as the release. */
export function parseCloudflareDeployedVersion(output: string): string {
  const record = newestWranglerRecord(output, deployRecordSchema);
  if (record === null) throw new Error('Wrangler output does not identify a deployed Worker version');
  return record.version_id;
}

const WRANGLER_OUTPUT_FILE = /^wrangler-output-.+\.json$/u;

const isMissing = (error: unknown) => (error as NodeJS.ErrnoException | null)?.code === 'ENOENT';

const fileNames = (directory: string): Effect.Effect<ReadonlySet<string>, unknown> => portStep(() => readdir(directory)).pipe(
  Effect.map((names): ReadonlySet<string> => new Set(names)),
  Effect.catchIf(isMissing, () => Effect.succeed(new Set<string>())),
);

const contents = (path: string): Effect.Effect<Buffer, unknown> => portStep(() => readFile(path)).pipe(
  Effect.catchIf(isMissing, () => Effect.succeed(Buffer.alloc(0))),
);

/**
 * Captures a deploy's Wrangler output without moving it. Workers Builds
 * attributes a deployed version to its build from the output file Wrangler
 * names itself in `WRANGLER_OUTPUT_FILE_DIRECTORY`; a file the deploy script
 * names, even in that directory, leaves the version without a build. So an
 * inherited path or directory is kept, and only a command outside Workers
 * Builds gets a temporary file. `cwd` is the Wrangler command's working directory.
 */
export function captureWranglerOutput(
  environment: Readonly<Record<string, string | undefined>>,
  cwd: string,
): Promise<WranglerOutputCapture> {
  return runPromise(Effect.gen(function* (): Effect.fn.Return<WranglerOutputCapture, unknown> {
    const inheritedPath = environment.WRANGLER_OUTPUT_FILE_PATH;
    if (inheritedPath) {
      const path = resolve(cwd, inheritedPath);
      const offset = (yield* contents(path)).length;
      return {
        environment: {},
        read: () => runPromise(contents(path).pipe(Effect.map((bytes) => bytes.subarray(offset).toString('utf8')))),
        dispose: () => runPromise(Effect.void),
      };
    }
    const inheritedDirectory = environment.WRANGLER_OUTPUT_FILE_DIRECTORY;
    if (inheritedDirectory) {
      const directory = resolve(cwd, inheritedDirectory);
      const existing = yield* fileNames(directory);
      return {
        environment: {},
        read: () => runPromise(Effect.gen(function* () {
          // Wrangler's names start with the write time, so name order is write order.
          const written = [...yield* fileNames(directory)]
            .filter((name) => WRANGLER_OUTPUT_FILE.test(name) && !existing.has(name))
            .sort();
          const files = yield* Effect.forEach(
            written,
            (name) => portStep(() => readFile(join(directory, name), 'utf8')),
            { concurrency: 'unbounded' },
          );
          return files.map((file) => file.trimEnd()).join('\n');
        })),
        dispose: () => runPromise(Effect.void),
      };
    }
    const path = join(tmpdir(), `wrangler-output-${randomUUID()}.json`);
    return {
      environment: { WRANGLER_OUTPUT_FILE_PATH: path },
      read: () => readFile(path, 'utf8'),
      dispose: () => rm(path, { force: true }),
    };
  }));
}
