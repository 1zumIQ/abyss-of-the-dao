import { describe, expect, it } from 'vitest';

import {
  WorkshopReviewProtocolSchemaVersion,
  type ListReviewQueueQueryV1,
} from '@/modules/review/domain';

import {
  reviewPublicationRoute,
  reviewQueueRoute,
  reviewSubmissionRoute,
} from './routes';

const ids = {
  publication: '01890d57-02d8-7cc1-98a1-123456789a01',
  submission: '01890d57-02d8-7cc1-98a1-123456789a02',
};

describe('review page routes', () => {
  it('constructs a canonical bounded queue route from the decoded query', () => {
    const query: ListReviewQueueQueryV1 = {
      schemaVersion: WorkshopReviewProtocolSchemaVersion,
      data: {
        packageType: 'mod',
        cursor: {
          submittedAt: '2026-07-21T01:02:03.000Z',
          submissionId: ids.submission,
        },
        limit: 60,
      },
    };
    const route = reviewQueueRoute(query);
    const url = new URL(route, 'https://daoyuan.example');

    expect(url.pathname).toBe('/workshop/review');
    expect(url.searchParams.get('packageType')).toBe('mod');
    expect(url.searchParams.get('cursor')).toMatch(/^[A-Za-z0-9_-]+$/u);
    expect(url.searchParams.get('limit')).toBe('60');
  });

  it('omits default queue query values', () => {
    expect(reviewQueueRoute({
      schemaVersion: WorkshopReviewProtocolSchemaVersion,
      data: { packageType: 'all', cursor: null, limit: 30 },
    })).toBe('/workshop/review');
  });

  it('constructs exact submission section and publication detail routes', () => {
    const submissionRoute = reviewSubmissionRoute(ids.submission, {
      kind: 'style',
      path: 'assets/snow.css',
    });
    const submissionUrl = new URL(submissionRoute, 'https://daoyuan.example');

    expect(submissionUrl.pathname).toBe(
      `/workshop/review/submissions/${ids.submission}`,
    );
    expect(Object.fromEntries(submissionUrl.searchParams)).toEqual({
      section: 'style',
      path: 'assets/snow.css',
    });
    expect(reviewPublicationRoute(ids.publication)).toBe(
      `/workshop/review/publications/${ids.publication}`,
    );
  });

  it('rejects non-domain route identities and section values', () => {
    expect(() => reviewSubmissionRoute('//evil.example', null)).toThrow();
    expect(() => reviewPublicationRoute('not-a-publication')).toThrow();
    expect(() => reviewSubmissionRoute(ids.submission, {
      kind: 'style',
      path: '//evil.example',
    })).toThrow();
  });
});
