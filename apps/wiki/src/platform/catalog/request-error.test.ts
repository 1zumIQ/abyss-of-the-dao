// @vitest-environment node

import { beforeEach, describe, expect, it, vi } from 'vitest';

import { WikiDatasetNotListedError, WikiDatasetUnavailableError } from '@daoyuan/data/dataset-reader';

const cacheLife = vi.hoisted(() => vi.fn());
vi.mock('next/cache', () => ({ cacheLife }));

import { recordWikiDatasetRequestError } from './request-error';
import { catalogRequestUnavailability, runWithCatalogRequestScope } from './request-scope';

beforeEach(() => {
  cacheLife.mockReset();
});

describe('request errors on unusable published bytes', () => {
  it('mark the request and keep its render out of the response cache', () => {
    const error = new Error('render failed', {
      cause: new WikiDatasetUnavailableError('Missing published value wiki:current', { key: 'wiki:current', reason: 'missing' }),
    });

    const unavailability = runWithCatalogRequestScope(() => {
      expect(recordWikiDatasetRequestError(error, 'failure-1')).toBe(true);
      return catalogRequestUnavailability();
    });

    expect(unavailability).toEqual({ failureId: 'failure-1', key: 'wiki:current' });
    expect(cacheLife).toHaveBeenCalledWith({ stale: 0, revalidate: 0, expire: 0 });
  });

  it('leave other failures, including an unlisted Dataset, to their own handling', () => {
    const unavailability = runWithCatalogRequestScope(() => {
      expect(recordWikiDatasetRequestError(new WikiDatasetNotListedError('builtin:v55'), 'failure-2')).toBe(false);
      expect(recordWikiDatasetRequestError(new Error('render failed'), 'failure-3')).toBe(false);
      return catalogRequestUnavailability();
    });

    expect(unavailability).toBeNull();
    expect(cacheLife).not.toHaveBeenCalled();
  });
});
