import { execFile, spawn } from 'node:child_process';
import { closeSync, fstatSync, openSync, readSync } from 'node:fs';
import { readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { StringDecoder } from 'node:string_decoder';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { z } from 'zod';

import { fixturePort, loadFixtureManifest, openingScenarioSchema, prepareTavernFixture, type FixtureManifest } from './fixture';

/**
 * Lifecycle of disposable opening fixtures, for `daoyuan tavern fixture`.
 * Creating prepares a new fixture (new instance ID and data root); starting
 * runs an existing one over its retained data. The host runs detached in
 * its own process group so it outlives the command, and records itself in
 * `host.json` inside the fixture root. Every action addresses one manifest
 * and verifies the served identity before touching a host: an occupied port
 * or a different instance is reported, never attached to, stopped or reseeded.
 */
const HOST_ENTRY = fileURLToPath(new URL('./serve-fixture.ts', import.meta.url));
const TSX_LOADER = pathToFileURL(createRequire(import.meta.url).resolve('tsx')).href;
const IDENTITY_TIMEOUT_MS = 2_000;
const STOP_TIMEOUT_MS = 15_000;
const run = promisify(execFile);

const hostRecordSchema = z.object({ pid: z.number().int().positive(), startedAt: z.iso.datetime() });
type HostRecord = z.infer<typeof hostRecordSchema>;

export class FixtureConflictError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'FixtureConflictError';
  }
}

type ServedIdentity =
  | Readonly<{ reachable: false }>
  | Readonly<{ reachable: true; kind?: string; instanceId?: string }>;

export type FixtureStatus = Readonly<{
  manifestPath: string;
  instanceId: string;
  url: string;
  port: number;
  modelUrl: string;
  root: string;
  dataRoot: string;
  pinned: Readonly<{ tavern: string; helper: string }> | null;
  /** Versions currently installed in the fixture runtime, compared with `pinned`. */
  installed: Readonly<{ tavern: string | null; helper: string | null }>;
  host: Readonly<{ pid: number; running: boolean; startedAt: string }> | null;
  served: ServedIdentity;
  /** The port serves exactly this fixture's identity. */
  ready: boolean;
}>;

function hostPath(fixture: FixtureManifest): string {
  return path.join(fixture.root, 'host.json');
}

async function readJson(file: string): Promise<unknown> {
  try {
    return JSON.parse(await readFile(file, 'utf8')) as unknown;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
}

async function readHost(fixture: FixtureManifest): Promise<HostRecord | null> {
  const value = await readJson(hostPath(fixture));
  return value === null ? null : hostRecordSchema.parse(value);
}

/** Whether `pid` is alive and is this fixture's host, not a reused process id. */
async function isFixtureHost(pid: number, manifestPath: string): Promise<boolean> {
  try {
    process.kill(pid, 0);
  } catch {
    return false;
  }
  try {
    const { stdout } = await run('ps', ['-ww', '-o', 'command=', '-p', String(pid)]);
    return stdout.includes(HOST_ENTRY) && stdout.includes(manifestPath);
  } catch {
    return false;
  }
}

/** The identity a loopback port serves, without following redirects. */
async function readServedIdentity(url: string): Promise<ServedIdentity> {
  try {
    const response = await fetch(`${url}/opening-e2e/identity.json`, {
      redirect: 'error',
      signal: AbortSignal.timeout(IDENTITY_TIMEOUT_MS),
    });
    if (!response.ok) return { reachable: true };
    const body = z.object({ kind: z.string().optional(), instanceId: z.string().optional() }).safeParse(await response.json());
    return body.success ? { reachable: true, ...body.data } : { reachable: true };
  } catch {
    return { reachable: false };
  }
}

/** Whether nothing listens on the loopback port. */
export function portIsFree(port: number): Promise<boolean> {
  return new Promise((resolvePromise) => {
    const server = createServer();
    server.once('error', () => resolvePromise(false));
    server.listen(port, '127.0.0.1', () => server.close(() => resolvePromise(true)));
  });
}

function freePort(): Promise<number> {
  return new Promise((resolvePromise, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      server.close(() => (typeof address === 'object' && address ? resolvePromise(address.port) : reject(new Error('No port'))));
    });
  });
}

async function installedVersions(fixture: FixtureManifest): Promise<FixtureStatus['installed']> {
  const version = async (file: string) => {
    const parsed = z.object({ version: z.string() }).safeParse(await readJson(file).catch(() => null));
    return parsed.success ? parsed.data.version : null;
  };
  return {
    tavern: await version(path.join(fixture.runtime, 'package.json')),
    helper: await version(path.join(fixture.data, 'default-user/extensions/JS-Slash-Runner/manifest.json')),
  };
}

async function load(manifestPath: string): Promise<Readonly<{ manifestPath: string; fixture: FixtureManifest }>> {
  // One spelling per manifest, so the recorded host command line matches across invocations.
  const resolved = await realpath(path.resolve(manifestPath));
  return { manifestPath: resolved, fixture: await loadFixtureManifest(resolved) };
}

export async function fixtureStatus(manifestPath: string): Promise<FixtureStatus> {
  const selected = await load(manifestPath);
  const { fixture } = selected;
  const host = await readHost(fixture);
  const served = await readServedIdentity(fixture.url);
  return {
    manifestPath: selected.manifestPath,
    instanceId: fixture.instanceId,
    url: fixture.url,
    port: fixturePort(fixture),
    modelUrl: fixture.modelUrl,
    root: fixture.root,
    dataRoot: fixture.data,
    pinned: fixture.pinned ?? null,
    installed: await installedVersions(fixture),
    host: host ? { ...host, running: await isFixtureHost(host.pid, selected.manifestPath) } : null,
    served,
    ready: served.reachable && served.kind === fixture.kind && served.instanceId === fixture.instanceId,
  };
}

/** Why the fixture's port cannot be used by it, or `null` when it is free or already serves it. */
async function portConflict(fixture: Pick<FixtureManifest, 'url' | 'instanceId'>): Promise<string | null> {
  const port = fixturePort(fixture);
  if (await portIsFree(port)) return null;
  const served = await readServedIdentity(fixture.url);
  if (served.reachable && served.instanceId === fixture.instanceId) return null;
  const other = served.reachable && served.instanceId ? `fixture instance ${served.instanceId}` : 'another process';
  return `Port ${port} is occupied by ${other}; choose another --port or stop that host`;
}

function launchDiagnostics(log: number, startOffset: number, status: FixtureStatus) {
  const end = fstatSync(log).size;
  if (end <= startOffset) return { tail: '', bindPort: undefined };
  const modelPort = Number(new URL(status.modelUrl).port);
  const chunk = Buffer.alloc(16 * 1024);
  const decoder = new StringDecoder('utf8');
  let carry = '';
  let bindPort: number | undefined;
  function scan(text: string, atEnd = false) {
    const window = carry + text;
    // Node reports the listen error directly. Tavern formats its own address-in-use message.
    const errors = /\blisten EADDRINUSE: address already in use \S+:(\d+)\b|\bAddress 127\.0\.0\.1:(\d+) is already in use/gu;
    for (const match of window.matchAll(errors)) {
      const matchEnd = match.index + match[0].length;
      // A port at the end of a chunk may have more digits in the next one.
      if (matchEnd < carry.length || (matchEnd === window.length && !atEnd)) continue;
      const port = Number(match[1] ?? match[2]);
      if (port === status.port || port === modelPort) bindPort = port;
    }
    carry = window.slice(-256);
  }
  for (let offset = startOffset; offset < end;) {
    const count = readSync(log, chunk, 0, Math.min(chunk.length, end - offset), offset);
    if (count === 0) break;
    scan(decoder.write(chunk.subarray(0, count)));
    offset += count;
  }
  scan(decoder.end(), true);
  const length = Math.min(2048, end - startOffset);
  const buffer = Buffer.alloc(length);
  const bytesRead = readSync(log, buffer, 0, length, end - length);
  // The excerpt can start inside a UTF-8 character.
  let first = 0;
  while (first < bytesRead && (buffer[first]! & 0xc0) === 0x80) first++;
  return { tail: buffer.toString('utf8', first, bytesRead).trim(), bindPort };
}

async function waitUntilReady(manifestPath: string, pid: number, options: StartOptions, log: number, startOffset: number): Promise<FixtureStatus> {
  const deadline = Date.now() + options.readyTimeoutMs;
  for (;;) {
    const status = await fixtureStatus(manifestPath);
    if (status.ready) return status;
    if (!(await isFixtureHost(pid, status.manifestPath))) {
      const { tail, bindPort } = launchDiagnostics(log, startOffset, status);
      if (bindPort !== undefined) {
        const conflict = bindPort === status.port ? await portConflict(status) : null;
        throw new FixtureConflictError(conflict ?? `Port ${bindPort} was occupied during startup\n${tail}`);
      }
      throw new Error(`The fixture host exited before serving ${status.instanceId}; see ${path.join(status.root, 'host.log')}${tail ? `\n${tail}` : ''}`);
    }
    if (Date.now() > deadline || options.signal?.aborted) {
      throw new Error(`The fixture host did not serve ${status.instanceId} within ${options.readyTimeoutMs} ms; see ${path.join(status.root, 'host.log')}`);
    }
    await new Promise((resolvePromise) => setTimeout(resolvePromise, 500));
  }
}

export type StartOptions = Readonly<{ readyTimeoutMs: number; signal?: AbortSignal; environment?: NodeJS.ProcessEnv }>;

/**
 * Starts an existing fixture's host over its retained data. A host that
 * already serves this fixture is reused; any other occupant of its port is
 * reported without being touched.
 */
export async function startFixture(manifestPath: string, options: StartOptions): Promise<Readonly<{ status: FixtureStatus; reused: boolean }>> {
  const selected = await load(manifestPath);
  const current = await fixtureStatus(selected.manifestPath);
  if (current.ready && current.host?.running) return { status: current, reused: true };
  const conflict = await portConflict(selected.fixture);
  if (conflict) throw new FixtureConflictError(conflict);
  const log = openSync(path.join(selected.fixture.root, 'host.log'), 'a+', 0o600);
  try {
    const startOffset = fstatSync(log).size;
    const child = spawn(process.execPath, ['--import', TSX_LOADER, HOST_ENTRY, selected.manifestPath], {
      cwd: path.dirname(HOST_ENTRY),
      detached: true,
      env: options.environment ?? process.env,
      stdio: ['ignore', log, log],
    });
    if (child.pid === undefined) throw new Error('Could not start the fixture host');
    const pid = child.pid;
    child.unref();
    await writeFile(hostPath(selected.fixture), `${JSON.stringify({ pid, startedAt: new Date().toISOString() })}\n`, { mode: 0o600 });
    return { status: await waitUntilReady(selected.manifestPath, pid, options, log, startOffset), reused: false };
  } finally {
    closeSync(log);
  }
}

export type CreateRequest = Readonly<{
  dependencies: string;
  scenarioPath: string;
  port: number;
  tavernSource?: string;
  helperSource?: string;
}>;

/** Prepares a new fixture with a fresh identity and data root on `port`, then starts it. */
export async function createFixture(request: CreateRequest, options: StartOptions): Promise<Readonly<{ status: FixtureStatus }>> {
  if (!(await portIsFree(request.port))) {
    const served = await readServedIdentity(`http://127.0.0.1:${request.port}`);
    const other = served.reachable && served.instanceId ? `fixture instance ${served.instanceId}` : 'another process';
    throw new FixtureConflictError(`Port ${request.port} is occupied by ${other}; choose another --port`);
  }
  const scenario = openingScenarioSchema.parse(JSON.parse(await readFile(request.scenarioPath, 'utf8')));
  const modelPort = await freePort();
  const fixture = await prepareTavernFixture(request.dependencies, `http://127.0.0.1:${modelPort}/v1`, scenario, {
    port: request.port,
    ...(request.tavernSource ? { tavernSource: request.tavernSource } : {}),
    ...(request.helperSource ? { helperSource: request.helperSource } : {}),
  });
  const manifestPath = path.join(fixture.root, 'fixture.json');
  try {
    const { status } = await startFixture(manifestPath, options);
    return { status };
  } catch (error) {
    if (error instanceof FixtureConflictError) await cleanFixture(manifestPath).catch(() => undefined);
    throw error;
  }
}

function signalHostGroup(pid: number, signal: 'SIGTERM' | 'SIGKILL'): void {
  try {
    process.kill(-pid, signal);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ESRCH') throw error;
  }
}

/** Stops only this fixture's recorded host; returns whether one was running. */
export async function stopFixture(manifestPath: string): Promise<Readonly<{ stopped: boolean; status: FixtureStatus }>> {
  const selected = await load(manifestPath);
  const host = await readHost(selected.fixture);
  let stopped = false;
  if (host && await isFixtureHost(host.pid, selected.manifestPath)) {
    signalHostGroup(host.pid, 'SIGTERM');
    const deadline = Date.now() + STOP_TIMEOUT_MS;
    while (await isFixtureHost(host.pid, selected.manifestPath)) {
      if (Date.now() > deadline) {
        signalHostGroup(host.pid, 'SIGKILL');
        break;
      }
      await new Promise((resolvePromise) => setTimeout(resolvePromise, 200));
    }
    stopped = true;
  }
  await rm(hostPath(selected.fixture), { force: true });
  return { stopped, status: await fixtureStatus(selected.manifestPath) };
}

/**
 * Stops this fixture and removes its temporary root. Only a root inside the
 * temporary directory with the fixture prefix is removed.
 */
export async function cleanFixture(manifestPath: string): Promise<Readonly<{ stopped: boolean; removed: string }>> {
  const selected = await load(manifestPath);
  const root = await realpath(selected.fixture.root);
  const temporary = await realpath(tmpdir());
  if (path.dirname(root) !== temporary || !path.basename(root).startsWith('daoyuan-opening-tavern-')) {
    throw new Error(`Refusing to remove ${root}: not a disposable fixture root in ${temporary}`);
  }
  const { stopped } = await stopFixture(selected.manifestPath);
  await rm(root, { recursive: true, force: true });
  return { stopped, removed: root };
}

/** What `clean` would remove, without touching anything. */
export async function planFixtureClean(manifestPath: string): Promise<Readonly<{ status: FixtureStatus; removes: string }>> {
  const status = await fixtureStatus(manifestPath);
  return { status, removes: await realpath(status.root) };
}
