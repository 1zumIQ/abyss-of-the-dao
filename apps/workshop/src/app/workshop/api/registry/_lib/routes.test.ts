import { describe, expect, it } from 'vitest';

import * as artifactRoute from '../packages/[packageId]/releases/[version]/artifact/route';
import * as assetsRoute from '../packages/[packageId]/releases/[version]/assets/route';
import * as entriesRoute from '../packages/[packageId]/releases/[version]/entries/route';
import * as readmeRawRoute from '../packages/[packageId]/releases/[version]/readme/raw/route';
import * as readmeRoute from '../packages/[packageId]/releases/[version]/readme/route';
import * as relationsRoute from '../packages/[packageId]/releases/[version]/relations/route';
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
      'release README',
      readmeRoute.runtime,
      readmeRoute.dynamic,
      readmeRoute.GET,
      readmeRoute.HEAD,
    ],
    [
      'raw release README',
      readmeRawRoute.runtime,
      readmeRawRoute.dynamic,
      readmeRawRoute.GET,
      readmeRawRoute.HEAD,
    ],
    [
      'release entries',
      entriesRoute.runtime,
      entriesRoute.dynamic,
      entriesRoute.GET,
      entriesRoute.HEAD,
    ],
    [
      'release assets',
      assetsRoute.runtime,
      assetsRoute.dynamic,
      assetsRoute.GET,
      assetsRoute.HEAD,
    ],
    [
      'release relations',
      relationsRoute.runtime,
      relationsRoute.dynamic,
      relationsRoute.GET,
      relationsRoute.HEAD,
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

});
