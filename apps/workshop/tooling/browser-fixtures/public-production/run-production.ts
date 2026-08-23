import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

import { runWorkshopCommand } from '../../deployment/contracts';
import {
  startPublicRouteRegistryFixture,
} from '../../http/public-route-registry-fixture';
import {
  decodePublicRouteRegistryFixture,
} from '../../http/public-route-registry-fixture-file';
import {
  startWorkshopProductionServer,
  stopWorkshopProductionServer,
} from '../../http/public-route-production-server';
import {
  PUBLIC_PRODUCTION_DEFAULT_PORT,
  PUBLIC_PRODUCTION_FIXTURE_PATH_VARIABLE,
} from './fixture-contract';

const PROJECT_ROOT = resolve(import.meta.dirname, '../../..');
const MONOREPO_ROOT = resolve(PROJECT_ROOT, '../..');
const BUILD_PUBLIC_SITE_ORIGIN = 'https://workshop-preview-e2e.invalid';

function requiredFixturePath(): string {
  const fixturePath = process.env[PUBLIC_PRODUCTION_FIXTURE_PATH_VARIABLE];
  if (!fixturePath) {
    throw new Error(
      `${PUBLIC_PRODUCTION_FIXTURE_PATH_VARIABLE} must reference the signed fixture`,
    );
  }
  return fixturePath;
}

async function buildFreshVercelArtifact(
  fixture: ReturnType<typeof decodePublicRouteRegistryFixture>,
): Promise<void> {
  const environment = Object.assign({ ...process.env }, {
    DAOYUAN_AUTH_ORIGIN: BUILD_PUBLIC_SITE_ORIGIN,
    DAOYUAN_WORKSHOP_DEPLOYMENT_TARGET: 'preview',
    DAOYUAN_WORKSHOP_DYMOD_TRUSTED_PUBLIC_KEY_REGISTRY:
      fixture.trustedPublicKeyRegistry,
    DAOYUAN_WORKSHOP_PLATFORM_PROVIDER: 'vercel',
    DAOYUAN_WORKSHOP_PUBLIC_BLOB_ORIGIN:
      new URL(fixture.contentBaseUrl).origin,
    DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true',
    NEXT_TELEMETRY_DISABLED: '1',
    NODE_ENV: 'production',
    PUBLIC_SITE_ORIGIN: BUILD_PUBLIC_SITE_ORIGIN,
    VERCEL_ENV: 'preview',
  });
  await runWorkshopCommand(
    resolve(MONOREPO_ROOT, 'node_modules/.bin/tsx'),
    [resolve(PROJECT_ROOT, 'tooling/deployment/run.ts'), 'build', 'vercel'],
    { cwd: PROJECT_ROOT, environment },
  );
}

function requestedPort(arguments_: readonly string[]): number {
  const input = arguments_.find((argument) => argument.startsWith('--port='));
  if (!input) return PUBLIC_PRODUCTION_DEFAULT_PORT;
  const port = Number(input.slice('--port='.length));
  if (!Number.isSafeInteger(port) || port < 1 || port > 65_535) {
    throw new TypeError(`Invalid Workshop fixture port: ${input}`);
  }
  return port;
}

const signedFixture = decodePublicRouteRegistryFixture(
  await readFile(requiredFixturePath(), 'utf8'),
);
await buildFreshVercelArtifact(signedFixture);
const fixture = await startPublicRouteRegistryFixture(signedFixture);
const server = await startWorkshopProductionServer(fixture, {
  port: requestedPort(process.argv.slice(2)),
  zoneEnabled: true,
});
let stopping = false;

async function stop(): Promise<void> {
  if (stopping) return;
  stopping = true;
  await stopWorkshopProductionServer(server.child);
  await fixture.close();
}

const completion = new Promise<void>((resolvePromise, reject) => {
  const handleSignal = () => {
    void stop().then(resolvePromise, reject);
  };
  process.once('SIGINT', handleSignal);
  process.once('SIGTERM', handleSignal);
  server.child.once('exit', (code, signal) => {
    if (stopping) return;
    reject(
      new Error(
        `Workshop fixture production server exited unexpectedly `
        + `(code=${code ?? 'none'}, signal=${signal ?? 'none'})\n`
        + server.diagnostics(),
      ),
    );
  });
});

process.stdout.write(
  `Workshop public production fixture ready at ${server.origin.origin}\n`,
);

try {
  await completion;
} finally {
  await stop();
}
