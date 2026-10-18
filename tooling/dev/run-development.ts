import { spawn, spawnSync } from 'node:child_process';
import { rm } from 'node:fs/promises';
import { resolve } from 'node:path';

import {
  developmentPort,
  developmentPortOffset,
  type DevelopmentZone,
} from '@daoyuan/config/development-ports';

const root = resolve(import.meta.dirname, '../..');
const zonePorts = {
  wiki: developmentPort('wiki', process.env),
  workshop: developmentPort('workshop', process.env),
  scripts: developmentPort('scripts', process.env),
  'check-ip': developmentPort('check-ip', process.env),
} satisfies Record<DevelopmentZone, number>;
const developmentDirectories = [
  'apps/wiki/.next/dev',
  'apps/workshop/.next/dev',
  'apps/scripts/.next/dev',
  'apps/check-ip/.next/dev',
];

type DevelopmentProvider = 'cloudflare' | 'vercel';

function parseProvider(arguments_: readonly string[]): DevelopmentProvider {
  return arguments_.includes('--vercel') ? 'vercel' : 'cloudflare';
}

function developmentOrigin(zone: DevelopmentZone): string {
  return `http://127.0.0.1:${zonePorts[zone]}`;
}

function developmentEnvironment(
  provider: DevelopmentProvider,
): NodeJS.ProcessEnv {
  const offset = developmentPortOffset(process.env);
  if (provider === 'vercel' && offset !== 0) {
    throw new Error(
      'DAOYUAN_DEV_PORT_OFFSET is only supported for Cloudflare development',
    );
  }
  const siteOrigin = developmentOrigin('wiki');
  return {
    ...process.env,
    DAOYUAN_DEV_PORT_OFFSET: String(offset),
    DAOYUAN_WIKI_PORT: String(zonePorts.wiki),
    DAOYUAN_WORKSHOP_PORT: String(zonePorts.workshop),
    DAOYUAN_SCRIPTS_PORT: String(zonePorts.scripts),
    DAOYUAN_CHECK_IP_PORT: String(zonePorts['check-ip']),
    DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true',
    WORKSHOP_ZONE_ORIGIN: developmentOrigin('workshop'),
    DAOYUAN_SCRIPTS_ZONE_ENABLED: 'true',
    SCRIPTS_ZONE_ORIGIN: developmentOrigin('scripts'),
    // The wiki environment file pins 3000; keep auth, canonical URLs, and the
    // predev Scripts asset build on the same origins as the actual listeners
    // when the ports are shifted.
    ...(offset === 0
      ? {}
      : {
        DAOYUAN_AUTH_ORIGIN: siteOrigin,
        NEXT_PUBLIC_SITE_URL: siteOrigin,
        NEXT_PUBLIC_CANONICAL_ORIGIN: siteOrigin,
        NEXT_PUBLIC_SCRIPT_APP_ORIGIN: siteOrigin,
        NEXT_PUBLIC_SCRIPT_ASSET_ORIGIN: developmentOrigin('scripts'),
      }),
  };
}

function releaseZonePorts(): void {
  for (const port of Object.values(zonePorts)) {
    spawnSync(
      process.execPath,
      ['--import', 'tsx', resolve(root, 'tooling/dev/kill-port.ts'), String(port)],
      { cwd: root, stdio: 'inherit' },
    );
  }
}

async function removeDevelopmentArtifacts(): Promise<void> {
  for (const path of developmentDirectories) {
    try {
      await rm(resolve(root, path), { recursive: true, force: true });
    } catch (error) {
      // Caches are only an optimization; keep the zones startable when the
      // host refuses the bulk deletion.
      console.warn(
        `Skipped removing ${path}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }
}

function runDevelopmentServer(
  provider: DevelopmentProvider,
  environment: NodeJS.ProcessEnv,
): void {
  const child = spawn(
    resolve(root, 'node_modules/.bin/turbo'),
    ['run', `dev:${provider}`],
    {
      cwd: root,
      env: environment,
      stdio: 'inherit',
    },
  );
  const forwardSignal = (signal: NodeJS.Signals): void => {
    child.kill(signal);
  };
  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.on(signal, forwardSignal);
  }
  child.once('error', (error) => {
    console.error(`Failed to start turbo: ${error.message}`);
    process.exitCode = 1;
  });
  child.once('exit', (code, signal) => {
    if (signal !== null) {
      process.removeListener('SIGINT', forwardSignal);
      process.removeListener('SIGTERM', forwardSignal);
      process.kill(process.pid, signal);
      return;
    }
    process.exitCode = code ?? 1;
  });
}

async function main(): Promise<void> {
  const arguments_ = process.argv.slice(2);
  const provider = parseProvider(arguments_);
  const clean = arguments_.includes('--clean');
  // Resolve (and validate) the provider environment before any destructive
  // cleanup so an unsupported combination fails without killing ports or
  // deleting caches.
  const environment = developmentEnvironment(provider);
  if (clean) {
    releaseZonePorts();
    await removeDevelopmentArtifacts();
  }
  runDevelopmentServer(provider, environment);
}

void main().catch((error: unknown) => {
  console.error(
    error instanceof Error
      ? error.message
      : 'Daoyuan development command failed',
  );
  process.exitCode = 1;
});
