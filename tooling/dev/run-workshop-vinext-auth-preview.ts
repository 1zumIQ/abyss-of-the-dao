import { spawn, type ChildProcess } from 'node:child_process';
import { createServer } from 'node:net';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

import * as Data from 'effect/Data';
import * as Effect from 'effect/Effect';
import * as Schedule from 'effect/Schedule';

import { developmentPort } from '@daoyuan/config/development-ports';
import { runPromise, type EffectRunner } from '@daoyuan/effect-kit/run';

import { wikiDevelopmentOrigins } from './development-origins';

const HOST = '127.0.0.1';
const WIKI_PORT = developmentPort('wiki', process.env);
const WORKSHOP_PORT = developmentPort('workshop', process.env);
const WORKSHOP_STARTUP_TIMEOUT_MILLISECONDS = 10 * 60 * 1_000;
const WORKSHOP_PROBE_TIMEOUT_MILLISECONDS = 1_000;
const WORKSHOP_POLL_MILLISECONDS = 200;
const PROCESS_STOP_TIMEOUT_MILLISECONDS = 5_000;
const PROCESS_STOP_POLL_MILLISECONDS = 100;
const repositoryRoot = resolve(import.meta.dirname, '../..');
const supportsProcessGroups = process.platform !== 'win32';

export type ChildResult = Readonly<{
  code: number | null;
  label: string;
  signal: NodeJS.Signals | null;
}>;

export type RunEvent = ChildResult | Readonly<{
  signal: 'SIGINT' | 'SIGTERM';
}>;

async function assertLoopbackPortAvailable(port: number): Promise<void> {
  await new Promise<void>((resolvePromise, reject) => {
    const server = createServer();
    server.once('error', (error: NodeJS.ErrnoException) => {
      reject(error.code === 'EADDRINUSE'
        ? new Error(`Local preview port ${HOST}:${port} is already in use`)
        : error);
    });
    server.listen(port, HOST, () => {
      server.close((error) => {
        if (error) reject(error);
        else resolvePromise();
      });
    });
  });
}

export async function assertLoopbackPortsAvailable(
  ports: readonly number[],
): Promise<void> {
  await Promise.all(ports.map(assertLoopbackPortAvailable));
}

function spawnCommand(
  label: string,
  arguments_: readonly string[],
  environment: NodeJS.ProcessEnv,
): Readonly<{ child: ChildProcess; completion: Promise<ChildResult> }> {
  const child = spawn('pnpm', [...arguments_], {
    cwd: repositoryRoot,
    detached: supportsProcessGroups,
    env: environment,
    stdio: 'inherit',
  });
  const completion = new Promise<ChildResult>((resolvePromise, reject) => {
    child.once('error', reject);
    child.once('exit', (code, signal) => {
      resolvePromise({ code, label, signal });
    });
  });
  return Object.freeze({ child, completion });
}

/** The Workshop did not answer as the Workshop within the startup window. */
export class WorkshopStartTimedOut extends Data.TaggedError('WorkshopStartTimedOut')<{
  readonly waitedFor: 'Workshop artifact preview';
  readonly timeoutMs: number;
  readonly message: string;
}> {}

/**
 * One readiness probe: a successful response carrying the Workshop zone
 * header within a second. Any failure or a slow answer means "not yet".
 */
const probeWorkshop = (fetchWorkshop: typeof fetch) => Effect.tryPromise({
  try: async (signal) => {
    const response = await fetchWorkshop(`http://${HOST}:${WORKSHOP_PORT}/workshop`, { redirect: 'manual', signal });
    await response.body?.cancel();
    return response.ok && response.headers.get('x-daoyuan-zone') === 'workshop';
  },
  catch: (cause) => cause,
}).pipe(
  Effect.timeoutOrElse({ duration: WORKSHOP_PROBE_TIMEOUT_MILLISECONDS, orElse: () => Effect.succeed(false) }),
  // A refused connection is the expected answer while the server starts.
  Effect.orElseSucceed(() => false),
);

type ReadinessOptions = Readonly<{
  fetchWorkshop?: typeof fetch;
  runner?: EffectRunner;
  timeoutMs?: number;
}>;

const runOptions = (runner: EffectRunner | undefined, signal?: AbortSignal) => ({
  ...(runner === undefined ? {} : { runner }),
  ...(signal === undefined ? {} : { signal }),
});

export async function isWorkshopReady(
  fetchWorkshop: typeof fetch = fetch,
  options: Pick<ReadinessOptions, 'runner'> = {},
): Promise<boolean> {
  return runPromise(probeWorkshop(fetchWorkshop), runOptions(options.runner));
}

/** Probes every 200 ms until the Workshop answers, for at most ten minutes; `signal` ends the wait. */
export async function waitForWorkshop(signal: AbortSignal, options: ReadinessOptions = {}): Promise<void> {
  const timeoutMs = options.timeoutMs ?? WORKSHOP_STARTUP_TIMEOUT_MILLISECONDS;
  await runPromise(probeWorkshop(options.fetchWorkshop ?? fetch).pipe(
    Effect.repeat(Schedule.spaced(WORKSHOP_POLL_MILLISECONDS).pipe(
      Schedule.setInputType<boolean>(),
      Schedule.while(({ input, elapsed }) => !input && elapsed < timeoutMs),
      Schedule.passthrough,
    )),
    Effect.flatMap((ready) => (ready ? Effect.void : Effect.fail(new WorkshopStartTimedOut({
      waitedFor: 'Workshop artifact preview',
      timeoutMs,
      message: 'Workshop artifact preview did not start within 10 minutes',
    })))),
    Effect.withSpan('dev.workshop-preview.wait-for-workshop'),
  ), runOptions(options.runner, signal));
}

function signalChildTree(
  child: ChildProcess,
  signal: NodeJS.Signals,
): void {
  if (!supportsProcessGroups || child.pid === undefined) {
    if (child.exitCode === null && child.signalCode === null) child.kill(signal);
    return;
  }
  try {
    process.kill(-child.pid, signal);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ESRCH') throw error;
  }
}

function isChildTreeRunning(child: ChildProcess): boolean {
  if (!supportsProcessGroups || child.pid === undefined) {
    return child.exitCode === null && child.signalCode === null;
  }
  try {
    process.kill(-child.pid, 0);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ESRCH') return false;
    throw error;
  }
}

/** Asks the child's process tree to stop, and kills it if it still runs after five seconds. */
async function stopChild(child: ChildProcess, options: Pick<ReadinessOptions, 'runner'> = {}): Promise<void> {
  if (!isChildTreeRunning(child)) return;
  signalChildTree(child, 'SIGTERM');
  const stopped = await runPromise(Effect.sync(() => !isChildTreeRunning(child)).pipe(
    Effect.repeat(Schedule.spaced(PROCESS_STOP_POLL_MILLISECONDS).pipe(
      Schedule.setInputType<boolean>(),
      Schedule.while(({ input, elapsed }) => !input && elapsed < PROCESS_STOP_TIMEOUT_MILLISECONDS),
      Schedule.passthrough,
    )),
  ), runOptions(options.runner));
  if (!stopped) signalChildTree(child, 'SIGKILL');
}

function signalEvent(): Readonly<{
  promise: Promise<RunEvent>;
  removeListeners: () => void;
}> {
  let resolveSignal: (event: RunEvent) => void = () => undefined;
  const promise = new Promise<RunEvent>((resolvePromise) => {
    resolveSignal = resolvePromise;
  });
  const handleInterrupt = () => resolveSignal({ signal: 'SIGINT' });
  const handleTermination = () => resolveSignal({ signal: 'SIGTERM' });
  process.once('SIGINT', handleInterrupt);
  process.once('SIGTERM', handleTermination);
  return Object.freeze({
    promise,
    removeListeners: () => {
      process.off('SIGINT', handleInterrupt);
      process.off('SIGTERM', handleTermination);
    },
  });
}

function exitCodeFor(event: RunEvent): number {
  if ('label' in event) {
    if (event.code !== null) return event.code;
    return event.signal === 'SIGINT' ? 130 : 143;
  }
  return event.signal === 'SIGINT' ? 130 : 143;
}

export type PreviewProcess = Readonly<{
  child: ChildProcess;
  completion: Promise<ChildResult>;
}>;

export type PreviewOrchestrationDependencies = Readonly<{
  assertPortsAvailable(ports: readonly number[]): Promise<void>;
  spawnWorkshop(): PreviewProcess;
  spawnWiki(): PreviewProcess;
  waitForWorkshop(signal: AbortSignal): Promise<void>;
  signal: Promise<RunEvent>;
  stopChild(child: ChildProcess): Promise<void>;
}>;

export async function runPreviewProcesses(
  dependencies: PreviewOrchestrationDependencies,
): Promise<number> {
  await dependencies.assertPortsAvailable([WIKI_PORT, WORKSHOP_PORT]);
  const startupAbortController = new AbortController();
  const children: ChildProcess[] = [];
  try {
    const workshop = dependencies.spawnWorkshop();
    children.push(workshop.child);

    const startup = await Promise.race([
      dependencies.waitForWorkshop(startupAbortController.signal)
        .then(() => Object.freeze({ ready: true as const })),
      workshop.completion,
      dependencies.signal,
    ]);
    startupAbortController.abort();
    if (!('ready' in startup)) {
      return exitCodeFor(startup);
    }

    await dependencies.assertPortsAvailable([WIKI_PORT]);
    const wiki = dependencies.spawnWiki();
    children.push(wiki.child);
    const completed = await Promise.race([
      workshop.completion,
      wiki.completion,
      dependencies.signal,
    ]);
    return exitCodeFor(completed);
  } finally {
    startupAbortController.abort();
    await Promise.all(children.map(
      (child) => dependencies.stopChild(child),
    ));
  }
}

async function main(): Promise<void> {
  const signal = signalEvent();
  try {
    process.exitCode = await runPreviewProcesses({
      assertPortsAvailable: assertLoopbackPortsAvailable,
      signal: signal.promise,
      spawnWiki: () => spawnCommand(
        'Wiki vinext development',
        ['--filter', '@daoyuan/wiki', 'dev:cloudflare'],
        {
          ...process.env,
          ...wikiDevelopmentOrigins(process.env),
          DAOYUAN_WIKI_PORT: String(WIKI_PORT),
          DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true',
          WORKSHOP_ZONE_ORIGIN: `http://${HOST}:${WORKSHOP_PORT}`,
        },
      ),
      spawnWorkshop: () => spawnCommand(
        'Workshop artifact preview',
        ['--filter', '@daoyuan/workshop', 'preview:vinext-auth'],
        { ...process.env },
      ),
      stopChild: (child) => stopChild(child),
      waitForWorkshop: (signal) => waitForWorkshop(signal),
    });
  } finally {
    signal.removeListeners();
  }
}

const entrypoint = process.argv[1]
  ? pathToFileURL(resolve(process.argv[1])).href
  : '';
if (import.meta.url === entrypoint) {
  void main().catch((error: unknown) => {
    console.error(
      error instanceof Error
        ? error.message
        : 'Workshop vinext auth preview failed',
    );
    process.exitCode = 1;
  });
}
