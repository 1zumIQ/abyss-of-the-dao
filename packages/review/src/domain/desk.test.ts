import { describe, expect, it } from 'vitest';

import { MAX_REVIEW_QUEUE_PAGE_SIZE } from './contracts';
import { reviewDecisionsResponseSchemaV1, reviewPublicationTasksResponseSchemaV1 } from './desk';
import { reviewQueueTransportResponseSchemaV1 } from './transport';

const publisherId = `pub_v1_${'a'.repeat(32)}`;
const operation = {
  releasePublicationId: '01890d57-02d8-7cc1-98a1-123456789a01',
  latestAttemptId: '01890d57-02d8-7cc1-98a1-123456789a02',
  packageId: `mod:${publisherId}.example`,
  packageType: 'mod',
  version: '1.0.0',
  status: 'pending',
  canRetry: false,
  failure: null,
  createdAt: '2026-07-19T01:00:00.000Z',
  updatedAt: '2026-07-19T01:00:00.000Z',
} as const;
const approval = {
  submissionId: '01890d57-02d8-7cc1-98a1-123456789a03',
  displayName: 'Snow',
  publisher: { publisherId, displayName: 'Snow Studio', username: 'snowstudio' },
  decidedAt: '2026-07-19T00:59:00.000Z',
  reviewer: { publisherId: `pub_v1_${'c'.repeat(32)}`, displayName: 'Moderator', username: 'moderator' },
};

describe('Review desk publication tasks', () => {
  it('pairs each publication with the approval that started it', () => {
    expect(reviewPublicationTasksResponseSchemaV1.parse({
      schemaVersion: 1,
      data: { items: [{ operation, approval }], nextCursor: null },
    }).data.items[0]?.approval.reviewer.displayName).toBe('Moderator');
  });

  it('names no publisher for official DLC and requires one for a MOD', () => {
    const dlc = { ...operation, packageId: 'dlc:daoyuan.example', packageType: 'dlc' } as const;
    expect(reviewPublicationTasksResponseSchemaV1.safeParse({
      schemaVersion: 1,
      data: { items: [{ operation: dlc, approval: { ...approval, publisher: null } }], nextCursor: null },
    }).success).toBe(true);
    expect(reviewPublicationTasksResponseSchemaV1.safeParse({
      schemaVersion: 1,
      data: { items: [{ operation: dlc, approval }], nextCursor: null },
    }).success).toBe(false);
    expect(reviewPublicationTasksResponseSchemaV1.safeParse({
      schemaVersion: 1,
      data: { items: [{ operation, approval: { ...approval, publisher: null } }], nextCursor: null },
    }).success).toBe(false);
  });

  it('rejects the shipped publication operations bytes, which pages refresh past', () => {
    // A first-party page projection (schema-evolution.md §2.1): the shape changed in place, so
    // bytes from the shipped writer, bare operations titled by package ID with no approval, fail
    // closed and the desk reloads.
    expect(reviewPublicationTasksResponseSchemaV1.safeParse(JSON.parse(
      '{"schemaVersion":1,"data":{"items":[{"releasePublicationId":"01890d57-02d8-7cc1-98a1-123456789a01","latestAttemptId":"01890d57-02d8-7cc1-98a1-123456789a02","packageId":"mod:pub_v1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.example","packageType":"mod","version":"1.0.0","status":"pending","canRetry":false,"failure":null,"createdAt":"2026-07-19T01:00:00.000Z","updatedAt":"2026-07-19T01:00:00.000Z"}],"nextCursor":null}}',
    )).success).toBe(false);
  });
});

describe('Review desk unavailable rows', () => {
  const unavailableDecision = {
    decisionId: '01890d57-02d8-7cc1-98a1-123456789a04',
    submissionId: '01890d57-02d8-7cc1-98a1-123456789a05',
    decidedAt: '2026-07-19T00:00:00.000Z',
  };

  it('reads the queue and Decided bytes sent before unavailable rows as having none', () => {
    const queue = JSON.parse(
      '{"schemaVersion":1,"data":{"allowedPackageTypes":["mod"],"lanes":{"waiting":0,"overdue":0,"stale":0,"scripts":0},"items":[],"nextCursor":null}}',
    ) as unknown;
    const decisions = JSON.parse(
      '{"schemaVersion":1,"data":{"allowedPackageTypes":["mod"],"items":[],"nextCursor":null}}',
    ) as unknown;
    expect(reviewQueueTransportResponseSchemaV1.parse(queue).data.unavailable).toEqual([]);
    expect(reviewDecisionsResponseSchemaV1.parse(decisions).data.unavailable).toEqual([]);
  });

  it('counts unavailable rows within the page size', () => {
    const page = (unavailable: number) => ({
      schemaVersion: 1,
      data: {
        allowedPackageTypes: ['mod'],
        items: [],
        unavailable: Array.from({ length: unavailable }, () => unavailableDecision),
        nextCursor: null,
      },
    });
    expect(reviewDecisionsResponseSchemaV1.safeParse(page(MAX_REVIEW_QUEUE_PAGE_SIZE)).success).toBe(true);
    expect(reviewDecisionsResponseSchemaV1.safeParse(page(MAX_REVIEW_QUEUE_PAGE_SIZE + 1)).success).toBe(false);
  });
});
