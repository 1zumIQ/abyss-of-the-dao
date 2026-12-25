import { spawn } from 'node:child_process';
import { rm } from 'node:fs/promises';
import { resolve } from 'node:path';

import * as Effect from 'effect/Effect';

import {
  developmentPort,
  developmentPortOffset,
  type DevelopmentZone,
} from '@daoyuan/config/development-ports';
import { portStep } from '@daoyuan/effect-kit/ports';

import { killPort } from './kill-port';
import { runDevelopmentCommand } from './run-command';
import { wikiDevelopmentOrigins } from './development-origins';

const root = resolve(import.meta.dirname, '../..');
const zonePorts = {
  wiki: developmentPort('wiki', process.env),
  workshop: developmentPort('workshop', process.env),
  scripts: developmentPort('scripts', process.env),
  'check-ip': developmentPort('check-ip', process.env),
  notifications: developmentPort('notifications', process.env),
  og: developmentPort('og', process.env),
} satisfies Record<DevelopmentZone, number>;
const developmentDirectories = [
  'apps/wiki/.next/dev',
  'apps/workshop/.next/dev',
  'apps/scripts/.next/dev',
  'apps/check-ip/.next/dev',
];

/** The App each zone runs; `daoyuan dev start --zone` selects from these. */
const developmentZonePackages = {
  wiki: '@daoyuan/wiki',
  workshop: '@daoyuan/workshop',
  scripts: '@daoyuan/scripts',
  'check-ip': '@daoyuan/check-ip',
  notifications: '@daoyuan/notification-worker',
  og: '@daoyuan/og-worker',
} as const satisfies Record<DevelopmentZone, string>;

function isDevelopmentZone(value: string): value is DevelopmentZone {
  return Object.hasOwn(developmentZonePackages, value);
}

/** One Turbo `--filter` per `--zone=<zone>`; none means every zone. */
function zoneFilters(arguments_: readonly string[]): string[] {
  return arguments_
    .filter((argument) => argument.startsWith('--zone='))
    .map((argument) => {
      const zone = argument.slice('--zone='.length);
      if (!isDevelopmentZone(zone)) {
        throw new Error(`Unknown development zone: ${zone}`);
      }
      return `--filter=${developmentZonePackages[zone]}`;
    });
}

function developmentOrigin(zone: DevelopmentZone): string {
  return `http://127.0.0.1:${zonePorts[zone]}`;
}

function developmentEnvironment(): NodeJS.ProcessEnv {
  const offset = developmentPortOffset(process.env);
  const siteOrigin = developmentOrigin('wiki');
  return {
    ...process.env,
    DAOYUAN_DEV_PORT_OFFSET: String(offset),
    DAOYUAN_WIKI_PORT: String(zonePorts.wiki),
    DAOYUAN_WORKSHOP_PORT: String(zonePorts.workshop),
    DAOYUAN_SCRIPTS_PORT: String(zonePorts.scripts),
    DAOYUAN_CHECK_IP_PORT: String(zonePorts['check-ip']),
    // `wrangler dev` (the notification and OG Workers) and the Cloudflare Vite
    // plugin (the other Workers) default to different local Worker registries,
    // so a service binding between them would find nothing. One registry per
    // checkout also keeps another worktree's Workers out of it.
    CLOUDFLARE_DEV_REGISTRY_PATH: process.env.CLOUDFLARE_DEV_REGISTRY_PATH
      || resolve(root, '.wrangler/dev-registry'),
    NOTIFICATIONS_ZONE_ORIGIN: developmentOrigin('notifications'),
    OG_ZONE_ORIGIN: developmentOrigin('og'),
    DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true',
    WORKSHOP_ZONE_ORIGIN: developmentOrigin('workshop'),
    DAOYUAN_SCRIPTS_ZONE_ENABLED: 'true',
    SCRIPTS_ZONE_ORIGIN: developmentOrigin('scripts'),
    ...wikiDevelopmentOrigins(process.env),
    // Keep the predev Scripts asset build on the shifted local origins too.
    ...(offset === 0
      ? {}
      : {
        NEXT_PUBLIC_SCRIPT_APP_ORIGIN: siteOrigin,
        NEXT_PUBLIC_SCRIPT_ASSET_ORIGIN: developmentOrigin('scripts'),
      }),
  };
}

function releaseZonePorts(): void {
  for (const port of Object.values(zonePorts)) {
    try {
      killPort(String(port));
    } catch (error) {
      // The zones may still start; a port that stays taken is then reported by its server.
      console.warn((error as Error).message);
    }
  }
}

const removeDevelopmentArtifacts = Effect.forEach(developmentDirectories, (path) => portStep(
  () => rm(resolve(root, path), { recursive: true, force: true }),
).pipe(
  // Caches are only an optimization; keep the zones startable when the
  // host refuses the bulk deletion.
  Effect.catch((error) => Effect.sync(() => {
    console.warn(
      `Skipped removing ${path}: ${
        error instanceof Error ? error.message : String(error)
      }`,
    );
  })),
), { discard: true });

function runDevelopmentServer(
  environment: NodeJS.ProcessEnv,
  arguments_: readonly string[],
): void {
  const child = spawn(
    resolve(root, 'node_modules/.bin/turbo'),
    ['run', 'dev:cloudflare', ...arguments_],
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

const main = Effect.gen(function* () {
  const arguments_ = process.argv.slice(2);
  const separator = arguments_.indexOf('--');
  const launcherArguments = separator === -1 ? arguments_ : arguments_.slice(0, separator);
  const clean = launcherArguments.includes('--clean');
  const forwardedArguments = [
    ...launcherArguments.filter(
      (argument) => argument !== '--clean' && !argument.startsWith('--zone='),
    ),
    ...(separator === -1 ? [] : arguments_.slice(separator)),
  ];
  // Resolve (and validate) the zones and the environment before any
  // destructive cleanup so an unsupported combination fails without killing
  // ports or deleting caches.
  const { filters, environment } = yield* Effect.try({
    try: () => ({ filters: zoneFilters(launcherArguments), environment: developmentEnvironment() }),
    catch: (cause) => cause,
  });
  if (clean) {
    releaseZonePorts();
    yield* removeDevelopmentArtifacts;
  }
  runDevelopmentServer(environment, [...filters, ...forwardedArguments]);
});

void runDevelopmentCommand(main);
