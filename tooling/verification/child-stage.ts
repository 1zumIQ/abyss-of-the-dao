import { execFile, type SpawnSyncReturns } from 'node:child_process';
import { promisify } from 'node:util';

/** What a stage prints as JSON; a stage that fails or prints something else says which stage it was. */
export async function readStageJson<Output>(
  command: string,
  args: readonly string[],
  { cwd, env = process.env }: Readonly<{ cwd: string; env?: NodeJS.ProcessEnv }>,
): Promise<Output> {
  const { stdout } = await promisify(execFile)(command, [...args], { cwd, env, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  try {
    return JSON.parse(stdout) as Output;
  } catch (cause) {
    throw new Error(`${[command, ...args.slice(0, 2)].join(' ')} did not print JSON`, { cause });
  }
}

/** The exit code of a stage that ran; a stage that a signal ended is named, since it has none. */
export function stageStatus(name: string, { status, signal, error }: SpawnSyncReturns<unknown>): number {
  if (error) throw error;
  if (signal !== null) process.stderr.write(`${name} was terminated by ${signal}\n`);
  return status ?? 1;
}

/** An error's message followed by its causes', for the last line of a failed gate. */
export function failureText(error: unknown): string {
  if (!(error instanceof Error)) return String(error);
  return error.cause === undefined ? error.message : `${error.message}: ${failureText(error.cause)}`;
}
