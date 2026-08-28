import { spawn, type ChildProcess } from 'node:child_process';
import { createServer } from 'node:net';
import { fileURLToPath, pathToFileURL } from 'node:url';

import type {
  PublicRouteRegistryFixture,
} from './public-route-registry-fixture';

const WORKSHOP_ROOT = fileURLToPath(new URL('../..', import.meta.url));
const NEXT_ENTRYPOINT = fileURLToPath(
  new URL('../../node_modules/next/dist/bin/next', import.meta.url),
);
const LOOPBACK_DISPATCHER = fileURLToPath(
  new URL('./install-loopback-fetch-dispatcher.mjs', import.meta.url),
);
const HOST = '127.0.0.1';
const STARTUP_DEADLINE_MILLISECONDS = 20_000;
const MAX_DIAGNOSTIC_LOG_CHARACTERS = 16_384;
const READINESS_PATH = `/workshop?query=${'x'.repeat(257)}`;
const AUTH_SESSION_SECRET = Buffer.alloc(32, 0x41).toString('base64');

export type RunningWorkshopProductionServer = Readonly<{
  child: ChildProcess;
  diagnostics(): string;
  origin: URL;
}>;

async function availablePort(): Promise<number> {
  return new Promise<number>((resolve, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(0, HOST, () => {
      const address = server.address();
      if (address === null || typeof address === 'string') {
        server.close();
        reject(new Error('Failed to reserve a loopback port'));
        return;
      }
      server.close((error) => {
        if (error) reject(error);
        else resolve(address.port);
      });
    });
  });
}

function loopbackDispatcherNodeOptions(
  fixture: PublicRouteRegistryFixture,
): string {
  const dispatcherUrl = pathToFileURL(LOOPBACK_DISPATCHER);
  dispatcherUrl.searchParams.set('origin', fixture.origin.origin);
  for (const targetOrigin of fixture.targetOrigins) {
    dispatcherUrl.searchParams.append('target', targetOrigin);
  }
  return `--import=${dispatcherUrl.href}`;
}

function productionServerEnvironment(
  fixture: PublicRouteRegistryFixture,
  zoneEnabled: boolean,
): Record<string, string | undefined> {
  return {
    PATH: process.env.PATH,
    LANG: process.env.LANG,
    LC_ALL: process.env.LC_ALL,
    TMPDIR: process.env.TMPDIR,
    ...fixture.environment,
    DAOYUAN_AUTH_SESSION_SECRET: AUTH_SESSION_SECRET,
    NODE_ENV: 'production',
    NODE_OPTIONS: loopbackDispatcherNodeOptions(fixture),
    NEXT_TELEMETRY_DISABLED: '1',
    __NEXT_PROCESSED_ENV: 'true',
    DAOYUAN_ENVIRONMENT: 'development',
    DAOYUAN_WORKSHOP_PLATFORM_PROVIDER: 'vercel',
    DAOYUAN_WORKSHOP_ZONE_ENABLED: zoneEnabled ? 'true' : 'false',
  };
}

function captureDiagnostics(child: ChildProcess): () => string {
  let output = '';
  const append = (chunk: unknown) => {
    output = `${output}${String(chunk)}`.slice(
      -MAX_DIAGNOSTIC_LOG_CHARACTERS,
    );
  };
  child.stdout?.on('data', append);
  child.stderr?.on('data', append);
  return () => output.trim();
}

async function waitForServer(
  child: ChildProcess,
  origin: URL,
  diagnostics: () => string,
): Promise<void> {
  const deadline = Date.now() + STARTUP_DEADLINE_MILLISECONDS;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(
        `Workshop production server exited before readiness\n${diagnostics()}`,
      );
    }
    try {
      await fetch(new URL(READINESS_PATH, origin), {
        redirect: 'manual',
        signal: AbortSignal.timeout(500),
      });
      return;
    } catch {
      await new Promise((resolve) => {
        setTimeout(resolve, 100);
      });
    }
  }
  throw new Error(
    `Workshop production server did not become ready\n${diagnostics()}`,
  );
}

export async function stopWorkshopProductionServer(
  child: ChildProcess,
): Promise<void> {
  if (child.exitCode !== null) return;
  child.kill('SIGTERM');
  await Promise.race([
    new Promise<void>((resolve) => {
      child.once('exit', () => resolve());
    }),
    new Promise<void>((resolve) => {
      setTimeout(resolve, 3_000);
    }),
  ]);
  if (child.exitCode === null) child.kill('SIGKILL');
}

export async function startWorkshopProductionServer(
  fixture: PublicRouteRegistryFixture,
  options: Readonly<{
    port?: number;
    zoneEnabled: boolean;
  }>,
): Promise<RunningWorkshopProductionServer> {
  const port = options.port ?? await availablePort();
  if (!Number.isSafeInteger(port) || port < 1 || port > 65_535) {
    throw new TypeError(`Invalid Workshop production server port: ${port}`);
  }
  const origin = new URL(`http://${HOST}:${port}/`);
  const child = spawn(
    process.execPath,
    [NEXT_ENTRYPOINT, 'start', '--hostname', HOST, '--port', String(port)],
    {
      cwd: WORKSHOP_ROOT,
      // Generated Worker binding types narrow the deployed Cloudflare value to
      // "true"; this Vercel fixture intentionally exercises the disabled value.
      env: productionServerEnvironment(
        fixture,
        options.zoneEnabled,
      ) as NodeJS.ProcessEnv,
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  );
  const diagnostics = captureDiagnostics(child);
  try {
    await waitForServer(child, origin, diagnostics);
  } catch (error) {
    await stopWorkshopProductionServer(child);
    throw error;
  }
  return Object.freeze({ child, diagnostics, origin });
}
