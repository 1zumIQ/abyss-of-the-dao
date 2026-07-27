import { access } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

import {
  startPublicRouteRegistryFixture,
} from './public-route-registry-fixture';
import {
  startWorkshopProductionServer,
  stopWorkshopProductionServer,
} from './public-route-production-server';

const BUILD_ID = fileURLToPath(new URL('../../.next/BUILD_ID', import.meta.url));
const DEFAULT_PORT = 3001;

function requestedPort(arguments_: readonly string[]): number {
  const input = arguments_.find((argument) => argument.startsWith('--port='));
  if (!input) return DEFAULT_PORT;
  const port = Number(input.slice('--port='.length));
  if (!Number.isSafeInteger(port) || port < 1 || port > 65_535) {
    throw new TypeError(`Invalid Workshop fixture port: ${input}`);
  }
  return port;
}

await access(BUILD_ID).catch(() => {
  throw new Error(
    'Workshop production build is missing; run pnpm --filter @daoyuan/workshop build first',
  );
});

const fixture = await startPublicRouteRegistryFixture();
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

const completion = new Promise<void>((resolve, reject) => {
  const handleSignal = () => {
    void stop().then(resolve, reject);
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
