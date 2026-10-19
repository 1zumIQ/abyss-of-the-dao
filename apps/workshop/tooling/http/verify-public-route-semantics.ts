import { access, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { z } from 'zod';
import {
  workshopExactReleasePagePath,
  workshopModalEntryEmbedPath,
  workshopPackagePagePath,
} from '@daoyuan/catalog/embed/protocol/workshop-entry-index';

import {
  registryReleaseHistoryApiPath,
  workshopPublisherPagePath,
} from '@/modules/registry/domain';

import {
  PUBLIC_ROUTE_FIXTURE_PACKAGE_ID,
  PUBLIC_ROUTE_FIXTURE_PUBLISHER_ID,
  PUBLIC_ROUTE_MISSING_PACKAGE_ID,
  PUBLIC_ROUTE_MISSING_PUBLISHER_ID,
  PUBLIC_ROUTE_MISSING_RELEASE_VERSION,
  startPublicRouteRegistryFixture,
} from './public-route-registry-fixture';
import {
  startWorkshopProductionServer,
  stopWorkshopProductionServer,
} from './public-route-production-server';

const BUILD_ID = fileURLToPath(new URL('../../.next/BUILD_ID', import.meta.url));
const CONFIGURATIONS_META = fileURLToPath(
  new URL('../../.next/server/app/workshop/configurations.meta', import.meta.url),
);
const HOST = '127.0.0.1';
const REQUEST_DEADLINE_MILLISECONDS = 5_000;
const CONFIGURATIONS_PATH = '/workshop/configurations';
const EMBED_SHELL_PATHS = [
  '/workshop/embed/opening-presets',
  workshopModalEntryEmbedPath(PUBLIC_ROUTE_FIXTURE_PACKAGE_ID, '1.0.0', 'entry_01890d57-02d8-7cc1-98a1-123456789abc'),
] as const;
const AUTHORING_DOCUMENTS = ['authoring-guide.md', 'mvu-fields.md'] as const;
// Directory filters and search are client URL state managed by nuqs. The route
// ignores oversized queries and renders its default projection with status 200.
const OVERSIZED_QUERY_PATH = `/workshop?query=${'x'.repeat(257)}`;
const FIXTURE_RELEASE_HISTORY_PATH = registryReleaseHistoryApiPath(
  PUBLIC_ROUTE_FIXTURE_PACKAGE_ID,
);
const MISSING_PACKAGE_PATH = workshopPackagePagePath(
  PUBLIC_ROUTE_MISSING_PACKAGE_ID,
);
const FIXTURE_PACKAGE_PATH = workshopPackagePagePath(
  PUBLIC_ROUTE_FIXTURE_PACKAGE_ID,
);
const FIXTURE_RELEASE_PATH = workshopExactReleasePagePath(
  PUBLIC_ROUTE_FIXTURE_PACKAGE_ID,
  '1.0.0',
);
const FIXTURE_PUBLISHER_PATH = workshopPublisherPagePath(
  PUBLIC_ROUTE_FIXTURE_PUBLISHER_ID,
);
const MISSING_RELEASE_PATH = workshopExactReleasePagePath(
  PUBLIC_ROUTE_FIXTURE_PACKAGE_ID,
  PUBLIC_ROUTE_MISSING_RELEASE_VERSION,
);
const MISSING_PUBLISHER_PATH = workshopPublisherPagePath(
  PUBLIC_ROUTE_MISSING_PUBLISHER_ID,
);

type ProbeResult = Readonly<{
  controlStatuses: Readonly<{
    configurations: number;
    fixturePackage: number;
    fixturePublisher: number;
    fixtureRelease: number;
    fixtureReleaseHistory: number;
    oversizedQuery: number;
  }>;
  notFoundStatuses: Readonly<{
    package: number;
    release: number;
    publisher: number;
  }>;
}>;

const nextPrerenderMetadataSchema = z.object({
  status: z.number().int().min(100).max(599).optional(),
  headers: z.record(z.string(), z.string()),
}).passthrough();

function assertHttp(
  condition: boolean,
  message: string,
): asserts condition {
  if (!condition) throw new Error(message);
}

function containsMetaRefresh(body: string): boolean {
  return /<meta\b[^>]*\bhttp-equiv=(?:"refresh"|'refresh'|refresh)/iu.test(body);
}

async function verifyConfigurationsPrerenderMetadata(): Promise<void> {
  const metadata = nextPrerenderMetadataSchema.parse(
    JSON.parse(await readFile(CONFIGURATIONS_META, 'utf8')) as unknown,
  );
  assertHttp(
    metadata.status === undefined || metadata.status === 200,
    `Expected the configurations prerender to be successful, received ${metadata.status}`,
  );
  assertHttp(
    metadata.headers['x-nextjs-prerender'] === '1',
    'Expected the configurations route to retain its static prerender',
  );
}

async function probeNotFound(
  origin: URL,
  pathname: string,
  label: string,
): Promise<number> {
  const response = await fetch(new URL(pathname, origin), {
    redirect: 'manual',
    signal: AbortSignal.timeout(REQUEST_DEADLINE_MILLISECONDS),
  });
  const body = await response.text();
  assertHttp(
    response.status === 404,
    `Expected ${label} to return 404, received ${response.status}`,
  );
  assertHttp(
    response.headers.get('x-daoyuan-zone') === 'workshop',
    `Expected ${label} to retain the Workshop zone header`,
  );
  assertHttp(
    response.headers.get('location') === null,
    `${label} unexpectedly redirected`,
  );
  assertHttp(
    !containsMetaRefresh(body),
    `${label} fell back to a meta refresh`,
  );
  return response.status;
}

async function probeOk(
  origin: URL,
  pathname: string,
  label: string,
): Promise<number> {
  const response = await fetch(new URL(pathname, origin), {
    redirect: 'manual',
    signal: AbortSignal.timeout(REQUEST_DEADLINE_MILLISECONDS),
  });
  const body = await response.text();
  assertHttp(
    response.status === 200,
    `Expected ${label} to return 200, received ${response.status}`,
  );
  assertHttp(
    response.headers.get('x-daoyuan-zone') === 'workshop',
    `Expected ${label} to retain the Workshop zone header`,
  );
  assertHttp(
    response.headers.get('location') === null,
    `${label} unexpectedly redirected`,
  );
  assertHttp(
    !containsMetaRefresh(body),
    `${label} fell back to a meta refresh`,
  );
  return response.status;
}

export async function verifyWorkshopPublicRouteSemantics(
  origin: URL,
): Promise<ProbeResult> {
  assertHttp(
    origin.protocol === 'http:'
      && (origin.hostname === HOST || origin.hostname === 'localhost')
      && origin.pathname === '/',
    'Workshop HTTP semantics probe only accepts a loopback origin',
  );

  const configurationsStatus = await probeOk(
    origin,
    CONFIGURATIONS_PATH,
    'the Workshop static consumer shell',
  );
  const fixtureReleaseHistoryStatus = await probeOk(
    origin,
    FIXTURE_RELEASE_HISTORY_PATH,
    'the signed Registry fixture release history API',
  );
  const fixturePublisherStatus = await probeOk(
    origin,
    FIXTURE_PUBLISHER_PATH,
    'the signed Registry fixture publisher',
  );
  const fixtureReleaseStatus = await probeOk(
    origin,
    FIXTURE_RELEASE_PATH,
    'the signed Registry fixture exact release',
  );
  const fixturePackageStatus = await probeOk(
    origin,
    FIXTURE_PACKAGE_PATH,
    'the signed Registry fixture package',
  );
  const oversizedQueryStatus = await probeOk(
    origin,
    OVERSIZED_QUERY_PATH,
    'an oversized directory query',
  );
  const missingPackageStatus = await probeNotFound(
    origin,
    MISSING_PACKAGE_PATH,
    'a valid but missing package',
  );
  const missingReleaseStatus = await probeNotFound(
    origin,
    MISSING_RELEASE_PATH,
    'a valid but missing release',
  );
  const missingPublisherStatus = await probeNotFound(
    origin,
    MISSING_PUBLISHER_PATH,
    'a valid but missing publisher',
  );

  return Object.freeze({
    controlStatuses: Object.freeze({
      configurations: configurationsStatus,
      fixturePackage: fixturePackageStatus,
      fixturePublisher: fixturePublisherStatus,
      fixtureRelease: fixtureReleaseStatus,
      fixtureReleaseHistory: fixtureReleaseHistoryStatus,
      oversizedQuery: oversizedQueryStatus,
    }),
    notFoundStatuses: Object.freeze({
      package: missingPackageStatus,
      release: missingReleaseStatus,
      publisher: missingPublisherStatus,
    }),
  });
}

type CacheHeader = 'x-nextjs-cache' | 'x-vinext-cache';

async function verifySharedResponses(
  origin: URL,
  pathnames: readonly string[],
  cacheHeader: CacheHeader,
): Promise<void> {
  for (const pathname of pathnames) {
    // Wait for the provider cache to finish populating after the first request.
    const deadline = Date.now() + REQUEST_DEADLINE_MILLISECONDS;
    let cacheStatus: string | null = null;
    do {
      const response = await fetch(new URL(pathname, origin), {
        headers: { 'accept-language': 'en' },
        signal: AbortSignal.timeout(REQUEST_DEADLINE_MILLISECONDS),
      });
      assertHttp(response.status === 200, `Cannot read ${pathname}: ${response.status}`);
      await response.text();
      assertHttp(response.headers.get('set-cookie') === null, `Shared response ${pathname} set a Cookie: ${response.headers.get('set-cookie')?.split('=')[0]}`);
      cacheStatus = response.headers.get(cacheHeader);
      if (cacheStatus === 'HIT') break;
      await new Promise((resolve) => setTimeout(resolve, 50));
    } while (Date.now() < deadline);
    assertHttp(cacheStatus === 'HIT', `${pathname} did not enter ISR: cache=${cacheStatus}`);
  }
}

export async function verifySharedEmbedShells(origin: URL, cacheHeader: CacheHeader): Promise<void> {
  await verifySharedResponses(origin, EMBED_SHELL_PATHS, cacheHeader);
}

// Detail pages have no build-time params; the first request generates them on demand.
export async function verifySharedPublicPages(origin: URL, cacheHeader: CacheHeader): Promise<void> {
  await verifySharedResponses(
    origin,
    [FIXTURE_PACKAGE_PATH, FIXTURE_RELEASE_PATH, FIXTURE_PUBLISHER_PATH],
    cacheHeader,
  );
}

export async function verifyAuthoringDocuments(origin: URL): Promise<void> {
  for (const filename of AUTHORING_DOCUMENTS) {
    const document = await fetch(new URL(`/workshop/${filename}`, origin), {
      redirect: 'manual',
      signal: AbortSignal.timeout(REQUEST_DEADLINE_MILLISECONDS),
    });
    assertHttp(document.status === 200, `Cannot read ${filename}`);
    assertHttp(
      document.headers.get('content-type')?.startsWith('text/markdown') === true
        && document.headers.get('cache-control')?.includes('no-store') === true,
      `${filename} lost Markdown or no-store headers`,
    );
    assertHttp(
      await document.text() === await readFile(
        new URL(`../../public/workshop/${filename}`, import.meta.url),
        'utf8',
      ),
      `${filename} differs from its published source`,
    );
  }
}

export async function verifyDisabledWorkshopResponse(origin: URL): Promise<number> {
  const response = await fetch(new URL(CONFIGURATIONS_PATH, origin), {
    redirect: 'manual',
    signal: AbortSignal.timeout(REQUEST_DEADLINE_MILLISECONDS),
  });
  const body = await response.text();
  assertHttp(
    response.status === 404,
    `Expected the disabled Workshop gate to return 404, received ${response.status}`,
  );
  assertHttp(
    body.length === 0,
    'Disabled Workshop gate unexpectedly rendered an application body',
  );
  assertHttp(
    response.headers.get('cache-control') === 'private, no-store',
    'Disabled Workshop gate lost its private no-store policy',
  );
  assertHttp(
    response.headers.get('x-daoyuan-zone') === 'workshop',
    'Disabled Workshop gate lost the Workshop zone header',
  );
  assertHttp(
    response.headers.get('location') === null,
    'Disabled Workshop gate unexpectedly redirected',
  );
  for (const pathname of EMBED_SHELL_PATHS) {
    const shell = await fetch(new URL(pathname, origin), {
      signal: AbortSignal.timeout(REQUEST_DEADLINE_MILLISECONDS),
    });
    assertHttp(shell.status === 404 && (await shell.text()) === '', 'Disabled Workshop exposed a cached embed shell');
    assertHttp(shell.headers.get('cache-control') === 'private, no-store', 'Disabled embed shell lost no-store');
  }
  for (const filename of AUTHORING_DOCUMENTS) {
    const document = await fetch(new URL(`/workshop/${filename}`, origin), {
      redirect: 'manual',
      signal: AbortSignal.timeout(REQUEST_DEADLINE_MILLISECONDS),
    });
    assertHttp(document.status === 404, `Disabled Workshop exposed ${filename}`);
    assertHttp((await document.text()) === '', `Disabled Workshop returned ${filename} content`);
  }
  return response.status;
}

async function verifyDisabledWorkshopGate(
  fixture: Awaited<ReturnType<typeof startPublicRouteRegistryFixture>>,
): Promise<number> {
  const before = fixture.metrics();
  const server = await startWorkshopProductionServer(
    fixture,
    { zoneEnabled: false },
  );
  try {
    const status = await verifyDisabledWorkshopResponse(server.origin);
    const after = fixture.metrics();
    assertHttp(
      after.currentReads === before.currentReads
        && after.indexReads === before.indexReads
        && after.unexpectedRequests === before.unexpectedRequests,
      'Disabled Workshop gate performed Registry provider I/O',
    );
    return status;
  } finally {
    await stopWorkshopProductionServer(server.child);
  }
}

async function main(): Promise<void> {
  await access(BUILD_ID).catch(() => {
    throw new Error(
      'Workshop production build is missing; run pnpm --filter @daoyuan/workshop build first',
    );
  });
  await verifyConfigurationsPrerenderMetadata();
  const fixture = await startPublicRouteRegistryFixture();

  try {
    const disabledGateStatus = await verifyDisabledWorkshopGate(fixture);
    const server = await startWorkshopProductionServer(
      fixture,
      { zoneEnabled: true },
    );
    try {
      let result: ProbeResult;
      try {
        const beforeShells = fixture.metrics();
        await verifySharedEmbedShells(server.origin, 'x-nextjs-cache');
        const afterShells = fixture.metrics();
        assertHttp(afterShells.currentReads === beforeShells.currentReads
          && afterShells.indexReads === beforeShells.indexReads
          && afterShells.unexpectedRequests === beforeShells.unexpectedRequests, 'Embed shell performed Registry I/O');
        result = await verifyWorkshopPublicRouteSemantics(server.origin);
        await verifyAuthoringDocuments(server.origin);
      } catch (error) {
        const failedMetrics = fixture.metrics();
        const message = error instanceof Error
          ? error.message
          : 'Workshop public HTTP semantics probe failed';
        throw new Error(
          `${message}; `
          + `current-reads=${failedMetrics.currentReads}, `
          + `index-reads=${failedMetrics.indexReads}, `
          + `unexpected-requests=${failedMetrics.unexpectedRequests}\n`
          + server.diagnostics(),
          { cause: error },
        );
      }
      const fixtureMetrics = fixture.metrics();
      assertHttp(
        fixtureMetrics.currentReads > 0,
        'Expected next start to read the private Registry current pointer',
      );
      assertHttp(
        fixtureMetrics.indexReads > 0,
        'Expected next start to verify the signed Registry Index',
      );
      assertHttp(
        fixtureMetrics.unexpectedRequests === 0,
        `Registry fixture received ${fixtureMetrics.unexpectedRequests} unexpected requests`,
      );
      process.stdout.write(
        'Workshop public HTTP semantics verified: '
        + `authoring-documents=${AUTHORING_DOCUMENTS.length}, `
        + `disabled=${disabledGateStatus}, `
        + `configurations=${result.controlStatuses.configurations}, `
        + `registry-history=${result.controlStatuses.fixtureReleaseHistory}, `
        + `fixture-publisher=${result.controlStatuses.fixturePublisher}, `
        + `fixture-release=${result.controlStatuses.fixtureRelease}, `
        + `fixture-package=${result.controlStatuses.fixturePackage}, `
        + `oversized-query=${result.controlStatuses.oversizedQuery}, `
        + `package=${result.notFoundStatuses.package}, `
        + `release=${result.notFoundStatuses.release}, `
        + `publisher=${result.notFoundStatuses.publisher}, `
        + `current-reads=${fixtureMetrics.currentReads}, `
        + `index-reads=${fixtureMetrics.indexReads}\n`,
      );
    } finally {
      await stopWorkshopProductionServer(server.child);
    }
  } finally {
    await fixture.close();
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}
