import { describe, expect, it } from 'vitest';

import * as uploadList from '../uploads/route';
import * as uploadReprocess from '../uploads/[uploadIntentId]/reprocess/route';
import * as privateObjectList from '../private-objects/route';
import * as privateObjectReprocess from '../private-objects/[privateObjectId]/reprocess/route';
import * as publicationList from '../publication-cleanups/route';
import * as publicationReprocess from '../publication-cleanups/[cleanupBatchId]/reprocess/route';

describe('Workshop cleanup administration Route Handler wiring', () => {
  it.each([
    ['upload list', uploadList.runtime, uploadList.dynamic, uploadList.GET],
    ['upload reprocess', uploadReprocess.runtime, uploadReprocess.dynamic, uploadReprocess.POST],
    ['private-object list', privateObjectList.runtime, privateObjectList.dynamic, privateObjectList.GET],
    ['private-object reprocess', privateObjectReprocess.runtime, privateObjectReprocess.dynamic, privateObjectReprocess.POST],
    ['publication list', publicationList.runtime, publicationList.dynamic, publicationList.GET],
    ['publication reprocess', publicationReprocess.runtime, publicationReprocess.dynamic, publicationReprocess.POST],
  ] as const)('keeps %s on the dynamic Node runtime', (
    _name,
    runtime,
    dynamic,
    handler,
  ) => {
    expect(runtime).toBe('nodejs');
    expect(dynamic).toBe('force-dynamic');
    expect(handler).toEqual(expect.any(Function));
  });

  it('does not broaden list or mutation methods', () => {
    expect('POST' in uploadList).toBe(false);
    expect('GET' in uploadReprocess).toBe(false);
    expect('POST' in privateObjectList).toBe(false);
    expect('GET' in privateObjectReprocess).toBe(false);
    expect('POST' in publicationList).toBe(false);
    expect('GET' in publicationReprocess).toBe(false);
  });
});
