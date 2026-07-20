import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import * as artifactRoute from '../packages/[packageId]/releases/[version]/artifact/route';
import * as releaseRoute from '../packages/[packageId]/releases/[version]/route';
import * as historyRoute from '../packages/[packageId]/releases/route';
import * as packageRoute from '../packages/[packageId]/route';
import * as packagesRoute from '../packages/route';
import * as publisherPackagesRoute from '../publishers/[publisherId]/packages/route';
import * as publisherRoute from '../publishers/[publisherId]/route';
import * as targetsRoute from '../targets/route';

describe('Workshop Registry Route Handler wiring', () => {
  it.each([
    [
      'packages',
      packagesRoute.runtime,
      packagesRoute.dynamic,
      packagesRoute.GET,
      packagesRoute.HEAD,
    ],
    [
      'latest package',
      packageRoute.runtime,
      packageRoute.dynamic,
      packageRoute.GET,
      packageRoute.HEAD,
    ],
    [
      'release history',
      historyRoute.runtime,
      historyRoute.dynamic,
      historyRoute.GET,
      historyRoute.HEAD,
    ],
    [
      'exact release',
      releaseRoute.runtime,
      releaseRoute.dynamic,
      releaseRoute.GET,
      releaseRoute.HEAD,
    ],
    [
      'publisher',
      publisherRoute.runtime,
      publisherRoute.dynamic,
      publisherRoute.GET,
      publisherRoute.HEAD,
    ],
    [
      'publisher packages',
      publisherPackagesRoute.runtime,
      publisherPackagesRoute.dynamic,
      publisherPackagesRoute.GET,
      publisherPackagesRoute.HEAD,
    ],
    [
      'targets',
      targetsRoute.runtime,
      targetsRoute.dynamic,
      targetsRoute.GET,
      targetsRoute.HEAD,
    ],
  ] as const)(
    'keeps %s on the dynamic Node runtime with explicit GET and HEAD',
    (_name, runtime, dynamic, get, head) => {
      expect(runtime).toBe('nodejs');
      expect(dynamic).toBe('force-dynamic');
      expect(get).toEqual(expect.any(Function));
      expect(head).toEqual(expect.any(Function));
    },
  );

  it('exposes explicit GET and HEAD for immutable artifact redirects', () => {
    expect(artifactRoute.runtime).toBe('nodejs');
    expect(artifactRoute.dynamic).toBe('force-dynamic');
    expect(artifactRoute.GET).toEqual(expect.any(Function));
    expect(artifactRoute.HEAD).toEqual(expect.any(Function));
    expect('POST' in artifactRoute).toBe(false);
  });

  it('keeps artifact redirects on the materialized Index-only boundary', () => {
    const routeSource = readFileSync(new URL(
      '../packages/[packageId]/releases/[version]/artifact/route.ts',
      import.meta.url,
    ), 'utf8');
    const runtimeSource = readFileSync(new URL(
      './materialized-artifact-runtime-handler.ts',
      import.meta.url,
    ), 'utf8');
    const projectionSource = readFileSync(new URL(
      '../../../../../modules/registry/server/materialized-artifact.ts',
      import.meta.url,
    ), 'utf8');
    const boundarySource = `${routeSource}\n${runtimeSource}\n${projectionSource}`;

    expect(routeSource).toContain('materialized-artifact-runtime-handler');
    expect(routeSource).not.toContain('runtime-handlers');
    expect(runtimeSource).toContain('getWorkshopMaterializedRegistryRuntime');
    expect(runtimeSource).toContain('loadSnapshot');
    expect(projectionSource).toContain('assertRegistrySnapshotDescriptorFreshAtV1');
    expect(boundarySource).not.toContain('getWorkshopRegistryService');
    expect(boundarySource).not.toContain('getRequestService');
    expect(boundarySource).not.toContain('withWorkshopDb');
    expect(boundarySource).not.toContain('drizzle');
    expect(boundarySource).not.toContain('loadWorkshopMaterializedReleaseDocument');
    expect(boundarySource).not.toContain('fetchReleaseDocumentBytes');
    expect(boundarySource).not.toContain('@/platform/blob');
  });
});
