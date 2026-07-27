import { describe, expect, it } from 'vitest';

import * as legacyDiffRoute from '../../submissions/[submissionId]/diff/route';
import * as rejectionRoute from '../../submissions/[submissionId]/rejection/route';
import * as revisionRoute from '../../submissions/[submissionId]/revisions/route';
import * as previewRoute from '../submissions/[submissionId]/assets/[assetId]/preview/route';
import * as claimRoute from '../submissions/[submissionId]/claim/route';
import * as decisionRoute from '../submissions/[submissionId]/decisions/route';
import * as entryRoute from '../submissions/[submissionId]/entries/[entryId]/route';
import * as readmeRoute from '../submissions/[submissionId]/readme/route';
import * as detailRoute from '../submissions/[submissionId]/route';
import * as diffRoute from '../submissions/[submissionId]/diff/route';
import * as styleRoute from '../submissions/[submissionId]/styles/[...stylePath]/route';
import * as queueRoute from '../submissions/route';

describe('Workshop review Route Handler wiring', () => {
  it.each([
    ['queue', queueRoute.runtime, queueRoute.dynamic, queueRoute.GET],
    ['detail', detailRoute.runtime, detailRoute.dynamic, detailRoute.GET],
    ['decision', decisionRoute.runtime, decisionRoute.dynamic, decisionRoute.POST],
    ['diff', diffRoute.runtime, diffRoute.dynamic, diffRoute.GET],
    ['legacy diff', legacyDiffRoute.runtime, legacyDiffRoute.dynamic, legacyDiffRoute.GET],
    ['rejection', rejectionRoute.runtime, rejectionRoute.dynamic, rejectionRoute.GET],
    ['revision', revisionRoute.runtime, revisionRoute.dynamic, revisionRoute.POST],
    ['asset preview', previewRoute.runtime, previewRoute.dynamic, previewRoute.GET],
  ] as const)('keeps %s on the dynamic Node runtime', (_name, runtime, dynamic, handler) => {
    expect(runtime).toBe('nodejs');
    expect(dynamic).toBe('force-dynamic');
    expect(handler).toEqual(expect.any(Function));
  });

  it('exposes both advisory claim methods without broadening other routes', () => {
    expect(claimRoute.runtime).toBe('nodejs');
    expect(claimRoute.dynamic).toBe('force-dynamic');
    expect(claimRoute.POST).toEqual(expect.any(Function));
    expect(claimRoute.DELETE).toEqual(expect.any(Function));

    expect('POST' in queueRoute).toBe(false);
    expect('DELETE' in decisionRoute).toBe(false);
    expect('POST' in previewRoute).toBe(false);
  });

  it.each([
    ['README source', readmeRoute],
    ['entry source', entryRoute],
    ['style source', styleRoute],
  ] as const)('exposes exact GET and HEAD handlers for %s', (_name, route) => {
    expect(route.runtime).toBe('nodejs');
    expect(route.dynamic).toBe('force-dynamic');
    expect(route.GET).toEqual(expect.any(Function));
    expect(route.HEAD).toEqual(expect.any(Function));
    expect('POST' in route).toBe(false);
  });
});
