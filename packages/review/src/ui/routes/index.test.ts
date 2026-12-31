import { describe, expect, it } from 'vitest';

import {
  WorkshopReviewProtocolSchemaVersion,
  parseReviewSubmissionSectionSearch,
  type ListReviewQueueQueryV1,
} from '@daoyuan/review/domain';

import {
  reviewDecisionsPagePath,
  reviewPublicationAttemptsApiPath,
  reviewSubmissionAssetPreviewApiPath,
  reviewSubmissionDecisionsApiPath,
  reviewSubmissionReadmeApiPath,
  reviewSubmissionStyleApiPath,
  reviewDeskViewPath,
  reviewPublicationPagePath,
  reviewQueuePagePath,
  reviewSubmissionDiffApiPath,
  reviewSubmissionEntryApiPath,
  reviewSubmissionPagePath,
} from '.';

const ids = {
  entry: 'entry_01890d57-02d8-7cc1-98a1-123456789a03',
  publication: '01890d57-02d8-7cc1-98a1-123456789a01',
  submission: '01890d57-02d8-7cc1-98a1-123456789a02',
};

describe('review ui routes', () => {
  it('round-trips a single opening-preset deep link without changing runtime entry routes', () => {
    const url = new URL(reviewSubmissionPagePath(ids.submission, { kind: 'opening-preset', entryId: ids.entry }), 'https://daoyuan.example');
    expect(parseReviewSubmissionSectionSearch(Object.fromEntries(url.searchParams))).toEqual({ kind: 'opening-preset', entryId: ids.entry });
    expect(parseReviewSubmissionSectionSearch({ section: 'opening-presets', offset: '0' })).toEqual({ kind: 'opening-presets', offset: 0 });
    expect(parseReviewSubmissionSectionSearch({ section: 'opening-preset', entryId: 'bad' })).toBeUndefined();
  });
  it('constructs a canonical bounded queue route from the decoded query', () => {
    const query: ListReviewQueueQueryV1 = {
      schemaVersion: WorkshopReviewProtocolSchemaVersion,
      data: {
        packageType: 'mod',
        lane: 'scripts',
        cursor: {
          submittedAt: '2026-07-21T01:02:03.000Z',
          submissionId: ids.submission,
        },
        limit: 60,
      },
    };
    const url = new URL(reviewQueuePagePath(query), 'https://daoyuan.example');

    expect(url.pathname).toBe('/workshop/review');
    expect(url.searchParams.get('packageType')).toBe('mod');
    expect(url.searchParams.get('cursor')).toMatch(/^[A-Za-z0-9_-]+$/u);
    expect(url.searchParams.get('limit')).toBe('60');
    expect(url.searchParams.get('lane')).toBe('scripts');
  });

  it('constructs desk tab and decided routes that keep the type filter', () => {
    expect(reviewDeskViewPath('waiting', 'all')).toBe('/workshop/review');
    expect(reviewDeskViewPath('waiting', 'mod')).toBe('/workshop/review?packageType=mod');
    expect(reviewDeskViewPath('publishing', 'mod')).toBe('/workshop/review?view=publishing&packageType=mod');
    const decided = new URL(reviewDecisionsPagePath({
      schemaVersion: WorkshopReviewProtocolSchemaVersion,
      data: {
        packageType: 'dlc',
        cursor: { decidedAt: '2026-07-21T01:02:03.000Z', decisionId: ids.submission },
        limit: 30,
      },
    }), 'https://daoyuan.example');
    expect(decided.searchParams.get('view')).toBe('decided');
    expect(decided.searchParams.get('packageType')).toBe('dlc');
    expect(decided.searchParams.get('cursor')).toMatch(/^[A-Za-z0-9_-]+$/u);
  });

  it('constructs exact submission and publication routes', () => {
    const submissionUrl = new URL(reviewSubmissionPagePath(ids.submission, {
      kind: 'style',
      path: 'assets/snow.css',
    }), 'https://daoyuan.example');

    expect(submissionUrl.pathname).toBe(
      `/workshop/review/submissions/${ids.submission}`,
    );
    expect(Object.fromEntries(submissionUrl.searchParams)).toEqual({
      section: 'style',
      path: 'assets/snow.css',
    });
    expect(reviewPublicationPagePath(ids.publication)).toBe(
      `/workshop/review/publications/${ids.publication}`,
    );
    expect(reviewSubmissionPagePath(ids.submission, {
      kind: 'relations',
      offset: 0,
    })).toBe(`/workshop/review/submissions/${ids.submission}?section=relations`);
    expect(reviewSubmissionDiffApiPath(ids.submission)).toBe(
      `/workshop/api/review/submissions/${ids.submission}/diff`,
    );
    expect(reviewSubmissionEntryApiPath(ids.submission, ids.entry)).toBe(
      `/workshop/api/review/submissions/${ids.submission}/entries/${ids.entry}`,
    );
  });

  it('constructs the routes a submission\'s content, decision and publication attempts use', () => {
    const submission = `/workshop/api/review/submissions/${ids.submission}`;
    const assetId = 'asset_01890d57-02d8-7cc1-98a1-123456789a10';
    expect(reviewSubmissionAssetPreviewApiPath(ids.submission, assetId)).toBe(`${submission}/assets/${assetId}/preview`);
    expect(reviewSubmissionReadmeApiPath(ids.submission)).toBe(`${submission}/readme`);
    expect(reviewSubmissionStyleApiPath(ids.submission, 'assets/theme.css')).toBe(`${submission}/styles/assets/theme.css`);
    expect(reviewSubmissionDecisionsApiPath(ids.submission)).toBe(`${submission}/decisions`);
    expect(reviewPublicationAttemptsApiPath(ids.publication))
      .toBe(`/workshop/api/review/publications/${ids.publication}/attempts`);
  });

  it('parses only exact section-specific page query shapes', () => {
    expect(parseReviewSubmissionSectionSearch({})).toBeNull();
    expect(parseReviewSubmissionSectionSearch(new URLSearchParams('section=entries&offset=1&offset=2'))).toBeUndefined();
    expect(parseReviewSubmissionSectionSearch(new URLSearchParams('section=constructor'))).toBeUndefined();
    expect(parseReviewSubmissionSectionSearch({
      section: 'relations',
      offset: '20',
    })).toEqual({ kind: 'relations', offset: 20 });
    expect(parseReviewSubmissionSectionSearch({
      section: 'package',
      offset: '1',
    })).toBeUndefined();
    expect(parseReviewSubmissionSectionSearch({
      section: 'entry',
      entryId: ['one', 'two'],
    })).toBeUndefined();
    expect(parseReviewSubmissionSectionSearch({
      unexpected: 'private',
    })).toBeUndefined();
  });

  it('rejects non-domain route identities and section values', () => {
    expect(() => reviewSubmissionPagePath('//evil.example', null)).toThrow();
    expect(() => reviewPublicationPagePath('not-a-publication')).toThrow();
    expect(() => reviewSubmissionPagePath(ids.submission, {
      kind: 'style',
      path: '//evil.example',
    })).toThrow();
  });
});
