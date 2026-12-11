import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath, pathToFileURL } from 'node:url';

/*
 * Runs test stages in one long-lived Node process instead of one `tsx`
 * process each.
 *
 * A stage is a TypeScript module whose default export the driver calls; its
 * resolved value travels back as the stage result. Every stage loads in its
 * own tsx namespace, so it gets a fresh module graph and sees the sources and
 * generated files earlier stages wrote, as a new process would. The driver
 * runs in the caller's working directory, which also selects tsx's tsconfig.
 *
 * Node runs this file directly by stripping its types, so it uses erasable
 * syntax and imports nothing but Node built-ins and tsx.
 */

type StageRequest = Readonly<{ id: number; module: string }>;
type StageResponse = Readonly<{ id: number } & ({ ok: true; value: unknown } | { ok: false; error: string })>;

export type StageDriver = Readonly<{
  /** Resolves with the stage's result; rejects with the stage's error stack. */
  run: (module: string) => Promise<unknown>;
  close: () => Promise<void>;
}>;

const driverPath = fileURLToPath(import.meta.url);

/** Starts the driver process in `cwd`. */
export function startStageDriver(cwd: string): StageDriver {
  const child = spawn(process.execPath, [driverPath], {
    cwd,
    stdio: ['ignore', 'ignore', 'pipe', 'ipc'],
  });
  let stderr = '';
  child.stderr?.setEncoding('utf8').on('data', (chunk: string) => { stderr += chunk; });
  const exited = once(child, 'exit');
  const pending = new Map<number, Readonly<{ resolve: (value: unknown) => void; reject: (error: Error) => void }>>();
  child.on('message', (message: StageResponse) => {
    const waiter = pending.get(message.id);
    pending.delete(message.id);
    if (message.ok) waiter?.resolve(message.value);
    else waiter?.reject(new Error(`Stage failed:\n${message.error}`));
  });
  child.on('exit', (code, signal) => {
    for (const waiter of pending.values()) {
      waiter.reject(new Error(`Stage driver exited (${signal ?? code}):\n${stderr}`));
    }
    pending.clear();
  });
  let nextId = 0;
  return {
    run: (module) => new Promise((resolve, reject) => {
      const id = nextId++;
      pending.set(id, { resolve, reject });
      child.send({ id, module } satisfies StageRequest);
    }),
    close: async () => {
      if (child.exitCode === null && child.signalCode === null) {
        child.disconnect();
        await exited;
      }
    },
  };
}

async function runStage({ id, module }: StageRequest): Promise<StageResponse> {
  const { register } = await import('tsx/esm/api');
  const namespace = register({ namespace: `stage-${id}` });
  try {
    const loaded = await namespace.import(pathToFileURL(module).href, import.meta.url) as { default: () => unknown };
    return { id, ok: true, value: await loaded.default() };
  } catch (error) {
    return { id, ok: false, error: String(error instanceof Error ? error.stack : error) };
  } finally {
    await namespace.unregister();
  }
}

if (process.argv[1] === driverPath && process.send) {
  // The caller awaits each stage before sending the next.
  process.on('message', (request: StageRequest) => {
    void runStage(request).then((response) => process.send?.(response));
  });
  process.on('disconnect', () => process.exit(0));
}
