import { readFile } from 'node:fs/promises';
import {
  WORKSHOP_OPENING_PRESETS_EMBED_PATH,
  workshopExactReleasePagePath,
  workshopModalEntryEmbedPath,
  workshopPackagePagePath,
} from '@daoyuan/content/workshop-identity';

import {
  registryReleaseHistoryApiPath,
  workshopPublisherPagePath,
} from '@daoyuan/registry/domain/routes';

import { releaseBrowseUrl } from '@daoyuan/registry/domain/release-browse';
import {
  PUBLIC_ROUTE_FIXTURE_PACKAGE_ID,
  PUBLIC_ROUTE_FIXTURE_PUBLISHER_ID,
  PUBLIC_ROUTE_MISSING_PACKAGE_ID,
  PUBLIC_ROUTE_MISSING_PUBLISHER_ID,
  PUBLIC_ROUTE_MISSING_RELEASE_VERSION,
} from './public-route-registry-fixture';

const HOST = '127.0.0.1';
const REQUEST_DEADLINE_MILLISECONDS = 5_000;
const CONFIGURATIONS_PATH = '/workshop/configurations';
const EMBED_SHELL_PATHS = [
  WORKSHOP_OPENING_PRESETS_EMBED_PATH,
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

function assertHttp(
  condition: boolean,
  message: string,
): asserts condition {
  if (!condition) throw new Error(message);
}

function containsMetaRefresh(body: string): boolean {
  return /<meta\b[^>]*\bhttp-equiv=(?:"refresh"|'refresh'|refresh)/iu.test(body);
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

type CacheHeader = 'x-vinext-cache';

async function verifySharedResponses(
  origin: URL,
  pathnames: readonly string[],
  cacheHeader: CacheHeader,
): Promise<void> {
  for (const pathname of pathnames) {
    // No cookie jar: a crawler must reuse the default locale without first
    // retaining a preference cookie. Wait for deferred storage admission.
    const deadline = Date.now() + REQUEST_DEADLINE_MILLISECONDS;
    let cacheStatus: string | null = null;
    do {
      const response = await fetch(new URL(pathname, origin), {
        headers: { 'accept-language': '' },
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

async function readStoredPage(
  origin: URL,
  pathname: string,
  cacheHeader: CacheHeader,
  init: Readonly<{ method?: 'GET' | 'HEAD'; headers?: Readonly<Record<string, string>> }> = {},
) {
  const conditional = Object.keys(init.headers ?? {}).some((name) => name.startsWith('if-'));
  const response = await fetch(new URL(pathname, origin), {
    method: init.method ?? 'GET',
    // Fetch adds `Cache-Control: no-cache` to a conditional request unless one is
    // present; a browser revalidating its cached copy sends no such directive.
    headers: { 'accept-language': 'en', ...(conditional ? { 'cache-control': 'max-age=0' } : {}), ...init.headers },
    signal: AbortSignal.timeout(REQUEST_DEADLINE_MILLISECONDS),
  });
  return {
    status: response.status,
    cacheStatus: response.headers.get(cacheHeader),
    etag: response.headers.get('etag'),
    body: await response.text(),
  };
}

// RFC 9110 conditional requests against the Response Store's own validator.
async function verifyStoredPageValidation(
  origin: URL,
  pathname: string,
  cacheHeader: CacheHeader,
): Promise<void> {
  const stored = await readStoredPage(origin, pathname, cacheHeader);
  assertHttp(stored.cacheStatus === 'HIT' && stored.etag !== null, `${pathname} has no stored validator`);
  const etag = stored.etag;
  const expectStored = async (
    label: string,
    init: Parameters<typeof readStoredPage>[3],
    status: number,
  ) => {
    const result = await readStoredPage(origin, pathname, cacheHeader, init);
    assertHttp(
      result.status === status && result.cacheStatus === 'HIT',
      `${pathname} ${label}: expected ${status} HIT, received ${result.status} ${result.cacheStatus}`,
    );
    assertHttp(
      status !== 200 || init?.method === 'HEAD' || result.body === stored.body,
      `${pathname} ${label} changed the stored body`,
    );
  };
  await expectStored('matching If-None-Match', { headers: { 'if-none-match': etag } }, 304);
  await expectStored('If-None-Match: *', { headers: { 'if-none-match': '*' } }, 304);
  await expectStored('unsatisfied If-Match', { headers: { 'if-match': '"deliberately-different"' } }, 412);
  await expectStored('invalid If-Modified-Since', { headers: { 'if-modified-since': 'yesterday' } }, 200);
  await expectStored('If-Range without Range', { headers: { 'if-range': etag } }, 200);
  const after = await readStoredPage(origin, pathname, cacheHeader);
  assertHttp(after.etag === etag && after.body === stored.body, `${pathname} validation replaced its stored entry`);

  const deadline = Date.now() + REQUEST_DEADLINE_MILLISECONDS;
  let head = await readStoredPage(origin, pathname, cacheHeader, { method: 'HEAD' });
  while (head.cacheStatus !== 'HIT' && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 50));
    head = await readStoredPage(origin, pathname, cacheHeader, { method: 'HEAD' });
  }
  assertHttp(head.cacheStatus === 'HIT' && head.etag !== null, `${pathname} HEAD did not enter ISR`);
  await expectStored('HEAD with matching If-None-Match', { method: 'HEAD', headers: { 'if-none-match': head.etag } }, 304);
  await expectStored('HEAD with Range', { method: 'HEAD', headers: { range: 'bytes=0-15' } }, 200);
}

// Detail pages have no build-time params; the first request generates them on demand.
export async function verifySharedPublicPages(origin: URL, cacheHeader: CacheHeader): Promise<void> {
  const pathnames = [FIXTURE_PACKAGE_PATH, FIXTURE_RELEASE_PATH, FIXTURE_PUBLISHER_PATH];
  await verifySharedResponses(origin, pathnames, cacheHeader);
  for (const pathname of pathnames) await verifyStoredPageValidation(origin, pathname, cacheHeader);
  for (const pathname of [FIXTURE_PACKAGE_PATH, FIXTURE_RELEASE_PATH]) {
    const flight = await readStoredPage(origin, pathname + '?_rsc=fixture', cacheHeader, {
      headers: { accept: 'text/x-component', rsc: '1', 'next-router-prefetch': '1' },
    });
    assertHttp(flight.body.includes('Harbour records') && flight.body.includes('Harbour guide')
      && !flight.body.includes('Snow falls over DaoYuan.'), `${pathname} prefetch lost the bounded first page`);
  }
}

export async function verifySharedRegistryReads(origin: URL, cacheHeader: CacheHeader): Promise<void> {
  const paths = ['/workshop/api/registry/packages?type=mod&limit=1', '/workshop/api/registry/packages?type=dlc&limit=1'];
  const identity = { packageId: PUBLIC_ROUTE_FIXTURE_PACKAGE_ID, version: '1.0.0' };
  const search = releaseBrowseUrl(identity, { kind: 'search', offset: 0 });
  await verifySharedResponses(origin, [FIXTURE_RELEASE_HISTORY_PATH, ...paths, search], cacheHeader);
  const [mods, dlcs] = await Promise.all(paths.map(async (path) => {
    const response = await fetch(new URL(path, origin), {
      signal: AbortSignal.timeout(REQUEST_DEADLINE_MILLISECONDS),
    });
    assertHttp(response.headers.get(cacheHeader) === 'HIT', `${path} did not reuse its entry`);
    const result = await response.json() as { data: { items: unknown[] } };
    return result.data.items.length;
  }));
  assertHttp(mods === 1 && dlcs === 0, 'Registry list filters shared the wrong cached response');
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
        new URL(`../../../public/workshop/${filename}`, import.meta.url),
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
