import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { parse as parseJsonc } from 'jsonc-parser';
import { z } from 'zod';

const PROJECT_ROOT = resolve(import.meta.dirname, '../..');
const HOST = '127.0.0.1';
const STARTUP_DEADLINE_MILLISECONDS = 45_000;
const MAX_DIAGNOSTIC_LOG_CHARACTERS = 16_384;
const WRANGLER_CONFIG_PATH = resolve(PROJECT_ROOT, 'wrangler.jsonc');

const wranglerConfigSchema = z.object({
  main: z.string(),
  assets: z.object({ directory: z.string() }).passthrough(),
}).passthrough();

const CLOUDFLARE_SECRET_NAMES = [
  'APPLAUSE_IP_HMAC_SECRET',
  'DAOYUAN_AUTH_SESSION_SECRET',
  'DAOYUAN_DISCORD_CLIENT_SECRET',
  'DAOYUAN_PRODUCTION_READINESS_SECRET',
  'KV_REST_API_TOKEN',
] as const;

const CLOUDFLARE_VARIABLE_NAMES = [
  'DAOYUAN_ENVIRONMENT',
  'DAOYUAN_AUTH_ORIGIN',
  'DAOYUAN_DISCORD_CLIENT_ID',
  'KV_REST_API_URL',
  'NEXT_PUBLIC_SITE_URL',
  'NEXT_PUBLIC_CANONICAL_ORIGIN',
  'NEXT_PUBLIC_LEGACY_ORIGINS',
  'APPLAUSE_ALLOWED_ORIGINS',
  'DAOYUAN_ASSET_ORIGIN',
  'DAOYUAN_ENABLE_AGENT_FRIENDLY',
  'DAOYUAN_WORKSHOP_ZONE_ENABLED',
  'DAOYUAN_SCRIPTS_ZONE_ENABLED',
  'CLOUDFLARE_WEB_ANALYTICS_TOKEN',
] as const;

export const AUTH_RUNTIME_ORIGIN = 'https://auth-runtime.example';
export const AUTH_RUNTIME_DISCORD_CLIENT_ID = '123456789012345678';

export type WikiAuthRuntime = 'next' | 'vinext';

export type RunningWikiAuthRuntime = Readonly<{
  child: ChildProcess;
  diagnostics(): string;
  origin: URL;
  runtime: WikiAuthRuntime;
  distDirectory: string;
  temporaryConfigDirectory?: string;
}>;

async function availablePort(): Promise<number> {
  return new Promise<number>((resolvePort, reject) => {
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
        else resolvePort(address.port);
      });
    });
  });
}

function runtimeEnvironment(
  runtime: WikiAuthRuntime,
  distDirectory: string,
): NodeJS.ProcessEnv {
  const sharedSecret = Buffer.alloc(32, 3).toString('base64');
  const assetOrigin = 'https://assets.example';
  return {
    PATH: process.env.PATH,
    LANG: process.env.LANG,
    LC_ALL: process.env.LC_ALL,
    TMPDIR: process.env.TMPDIR,
    CI: '1',
    NODE_ENV: 'development',
    NEXT_TELEMETRY_DISABLED: '1',
    __NEXT_PROCESSED_ENV: 'true',
    DAOYUAN_ARCHITECTURE_BASELINE_NEXT_DIST_DIR: distDirectory,
    DAOYUAN_WIKI_PLATFORM_PROVIDER: runtime === 'next' ? 'vercel' : 'cloudflare',
    ...(runtime === 'next'
      ? { VERCEL_ENV: 'preview' }
      : { DAOYUAN_ENVIRONMENT: 'preview' }),
    DAOYUAN_AUTH_ORIGIN: AUTH_RUNTIME_ORIGIN,
    DAOYUAN_DISCORD_CLIENT_ID: AUTH_RUNTIME_DISCORD_CLIENT_ID,
    DAOYUAN_DISCORD_CLIENT_SECRET: 'runtime-contract-discord-secret',
    DAOYUAN_AUTH_SESSION_SECRET: sharedSecret,
    DAOYUAN_PRODUCTION_READINESS_SECRET: Buffer.alloc(32, 9).toString('base64url'),
    APPLAUSE_IP_HMAC_SECRET: Buffer.alloc(32, 7).toString('base64'),
    KV_REST_API_URL: 'https://redis.example',
    KV_REST_API_TOKEN: 'runtime-contract-redis-token',
    NEXT_PUBLIC_SITE_URL: AUTH_RUNTIME_ORIGIN,
    NEXT_PUBLIC_CANONICAL_ORIGIN: AUTH_RUNTIME_ORIGIN,
    NEXT_PUBLIC_LEGACY_ORIGINS: '',
    APPLAUSE_ALLOWED_ORIGINS: '',
    DAOYUAN_ASSET_ORIGIN: assetOrigin,
    NEXT_PUBLIC_ASSET_CDN_BASE_URL: assetOrigin,
    DAOYUAN_ENABLE_AGENT_FRIENDLY: 'true',
    DAOYUAN_WORKSHOP_ZONE_ENABLED: 'false',
    DAOYUAN_SCRIPTS_ZONE_ENABLED: 'false',
    CLOUDFLARE_WEB_ANALYTICS_TOKEN: 'runtime-contract-analytics-token',
  };
}

function requiredEnvironmentValue(
  environment: NodeJS.ProcessEnv,
  name: string,
): string {
  const value = environment[name];
  if (value === undefined) {
    throw new Error(`Auth runtime fixture is missing ${name}`);
  }
  return value;
}

async function createCloudflareRuntimeConfig(
  environment: NodeJS.ProcessEnv,
): Promise<Readonly<{ configPath: string; directory: string }>> {
  const decoded: unknown = parseJsonc(await readFile(WRANGLER_CONFIG_PATH, 'utf8'));
  const source = wranglerConfigSchema.parse(decoded);
  const directory = await mkdtemp(join(tmpdir(), 'daoyuan-wiki-auth-runtime-'));
  try {
    const configPath = join(directory, 'wrangler.json');
    const variables = Object.fromEntries(CLOUDFLARE_VARIABLE_NAMES.map((name) => [
      name,
      requiredEnvironmentValue(environment, name),
    ]));
    await writeFile(configPath, `${JSON.stringify({
      ...source,
      $schema: resolve(PROJECT_ROOT, '../../node_modules/wrangler/config-schema.json'),
      main: resolve(PROJECT_ROOT, source.main),
      assets: {
        ...source.assets,
        directory: resolve(PROJECT_ROOT, source.assets.directory),
      },
      vars: variables,
    }, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
    await writeFile(
      join(directory, '.dev.vars'),
      `${CLOUDFLARE_SECRET_NAMES.map((name) => (
        `${name}=${JSON.stringify(requiredEnvironmentValue(environment, name))}`
      )).join('\n')}\n`,
      { encoding: 'utf8', mode: 0o600 },
    );
    return Object.freeze({ configPath, directory });
  } catch (error) {
    await rm(directory, { recursive: true, force: true });
    throw error;
  }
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

function childHasExited(child: ChildProcess): boolean {
  return child.exitCode !== null || child.signalCode !== null;
}

async function waitForRuntime(
  child: ChildProcess,
  origin: URL,
  diagnostics: () => string,
  runtime: WikiAuthRuntime,
): Promise<void> {
  const deadline = Date.now() + STARTUP_DEADLINE_MILLISECONDS;
  while (Date.now() < deadline) {
    if (childHasExited(child)) {
      throw new Error(
        `${runtime} auth runtime exited before readiness\n${diagnostics()}`,
      );
    }
    try {
      const response = await fetch(new URL('/api/auth/session', origin), {
        redirect: 'manual',
        signal: AbortSignal.timeout(1_000),
      });
      await response.body?.cancel();
      return;
    } catch {
      // The framework is still starting or compiling the first route.
    }
    await new Promise((resolveWait) => {
      setTimeout(resolveWait, 100);
    });
  }
  throw new Error(
    `${runtime} auth runtime did not become ready\n${diagnostics()}`,
  );
}

export async function stopWikiAuthRuntime(
  server: RunningWikiAuthRuntime,
): Promise<void> {
  const { child } = server;
  if (!childHasExited(child)) {
    child.kill('SIGTERM');
    await Promise.race([
      new Promise<void>((resolveExit) => {
        child.once('exit', () => resolveExit());
      }),
      new Promise<void>((resolveTimeout) => {
        setTimeout(resolveTimeout, 3_000);
      }),
    ]);
    if (!childHasExited(child)) child.kill('SIGKILL');
  }
  await rm(resolve(PROJECT_ROOT, server.distDirectory), {
    recursive: true,
    force: true,
  });
  if (server.temporaryConfigDirectory) {
    await rm(server.temporaryConfigDirectory, { recursive: true, force: true });
  }
}

export async function startWikiAuthRuntime(
  runtime: WikiAuthRuntime,
): Promise<RunningWikiAuthRuntime> {
  const port = await availablePort();
  const origin = new URL(`http://${HOST}:${port}/`);
  const distDirectory = `.next/architecture-baseline-auth-runtime-${runtime}`;
  const environment = runtimeEnvironment(runtime, distDirectory);
  const cloudflareConfig = runtime === 'vinext'
    ? await createCloudflareRuntimeConfig(environment)
    : undefined;
  if (cloudflareConfig) {
    environment.CLOUDFLARE_VITE_WRANGLER_CONFIG_PATH = cloudflareConfig.configPath;
  }
  await rm(resolve(PROJECT_ROOT, distDirectory), {
    recursive: true,
    force: true,
  });
  const child = spawn(
    resolve(PROJECT_ROOT, `node_modules/.bin/${runtime}`),
    ['dev', '--hostname', HOST, '--port', String(port)],
    {
      cwd: PROJECT_ROOT,
      env: environment,
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  );
  const diagnostics = captureDiagnostics(child);
  const server = Object.freeze({
    child,
    diagnostics,
    origin,
    runtime,
    distDirectory,
    ...(cloudflareConfig
      ? { temporaryConfigDirectory: cloudflareConfig.directory }
      : {}),
  });
  try {
    await waitForRuntime(child, origin, diagnostics, runtime);
  } catch (error) {
    await stopWikiAuthRuntime(server);
    throw error;
  }
  return server;
}
