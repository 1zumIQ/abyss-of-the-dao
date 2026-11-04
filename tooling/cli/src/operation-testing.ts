import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, relative } from 'node:path';

import {
  formatJsonArtifact,
  type ArtifactWriter,
  type OperationContext,
  type OperationReference,
  type StepRecord,
} from '@daoyuan/cli/operation';

/** Run artifacts under the run directory, reported relative to the repository. */
function artifactWriter(runDirectory: string, repositoryRoot: string): ArtifactWriter {
  const write = async (name: string, content: string | Uint8Array) => {
    const path = join(runDirectory, name);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, content);
    return relative(repositoryRoot, path);
  };
  return {
    path: (name) => join(runDirectory, name),
    write,
    writeJson: (name, value) => write(name, formatJsonArtifact(value)),
  };
}

/**
 * An in-memory operation context for owner unit tests: steps, logs and
 * artifacts are recorded instead of reported to a CLI supervisor.
 */
export type TestOperationContext = Readonly<{
  context: OperationContext;
  steps: StepRecord[];
  /** The debug reference of each step that declared one, by step name. */
  debug: Record<string, OperationReference>;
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
  const debug: Record<string, OperationReference> = {};
  const logs: string[] = [];
  const context: OperationContext = {
    runId: basename(runDirectory),
    log: {
      info: (message) => logs.push(message),
      warn: (message) => logs.push(message),
      error: (message) => logs.push(message),
    },
    steps: {
      async run(name, step, options) {
        if (options?.debug) debug[name] = options.debug;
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
    artifacts: artifactWriter(runDirectory, repositoryRoot),
    signal: new AbortController().signal,
    repositoryRoot,
    workspaceRoot: options.workspaceRoot ?? repositoryRoot,
    environment: options.environment ?? {},
    ...(options.secretInput === undefined ? {} : { secretInput: options.secretInput }),
  };
  return { context, steps, debug, logs };
}
