import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';

import type { OperationContext, StepRecord } from '@daoyuan/cli/operation';

/**
 * An in-memory operation context for owner unit tests: steps, logs and
 * artifacts are recorded instead of reported to a CLI supervisor.
 */
export type TestOperationContext = Readonly<{
  context: OperationContext;
  steps: StepRecord[];
  logs: string[];
}>;

export async function createTestOperationContext(
  options: Readonly<{
    environment?: Readonly<Record<string, string | undefined>>;
    workspaceRoot?: string;
    repositoryRoot?: string;
    secretInput?: string;
  }> = {},
): Promise<TestOperationContext> {
  const runDirectory = await mkdtemp(join(tmpdir(), 'daoyuan-operation-'));
  const repositoryRoot = options.repositoryRoot ?? runDirectory;
  const steps: StepRecord[] = [];
  const logs: string[] = [];
  const context: OperationContext = {
    log: {
      info: (message) => logs.push(message),
      warn: (message) => logs.push(message),
      error: (message) => logs.push(message),
    },
    steps: {
      async run(name, step) {
        try {
          const value = await step();
          steps.push({ name, status: 'passed', durationMs: 0 });
          return value;
        } catch (error) {
          const status = (error as { status?: StepRecord['status'] }).status ?? 'failed';
          steps.push({ name, status, durationMs: 0, detail: (error as Error).message });
          throw error;
        }
      },
      skip(name, detail) {
        steps.push({ name, status: 'skipped', durationMs: 0, detail });
      },
    },
    artifacts: {
      path: (name) => join(runDirectory, name),
      async write(name, content) {
        const path = join(runDirectory, name);
        await mkdir(dirname(path), { recursive: true });
        await writeFile(path, content);
        return relative(repositoryRoot, path);
      },
    },
    signal: new AbortController().signal,
    repositoryRoot,
    workspaceRoot: options.workspaceRoot ?? repositoryRoot,
    environment: options.environment ?? {},
    ...(options.secretInput === undefined ? {} : { secretInput: options.secretInput }),
  };
  return { context, steps, logs };
}
