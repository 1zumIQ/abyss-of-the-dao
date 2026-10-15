/** @vitest-environment jsdom */

import { fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';

import type { WorkshopPublicationStatusDataV1 } from '@/modules/publication/domain/browser-transport';
import { ReviewPublicationData } from './ReviewPublicationData';

const mocks = vi.hoisted(() => ({
  mutate: vi.fn(async () => undefined),
  sendMutation: vi.fn(async (_request: { body: { data: { clientRequestId: string } } }) => (
    { schemaVersion: 1, data: {} }
  )),
}));

vi.mock('swr', () => ({ useSWRConfig: () => ({ mutate: mocks.mutate }) }));
vi.mock('@/modules/shell/ui/client-http', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/modules/shell/ui/client-http')>(),
  sendWorkshopMutation: mocks.sendMutation,
}));
vi.mock('@/modules/review/ui/review-page', () => ({
  ReviewPage: ({ children }: { children: ReactNode }) => children,
}));
vi.mock('./hooks', () => ({
  useReviewPublication: () => ({
    data: publication,
    error: undefined,
    isLoading: false,
    mutate: mocks.mutate,
  }),
}));

const releasePublicationId = '01890d57-02d8-7cc1-98a1-123456789a01';
const firstAttemptId = '01890d57-02d8-7cc1-98a1-123456789a02';
const nextAttemptId = '01890d57-02d8-7cc1-98a1-123456789a03';
const uuidV7Pattern = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
let publication: WorkshopPublicationStatusDataV1;

describe('ReviewPublicationData retry lifecycle', () => {
  it('offers another retry only when the publication projection exposes a new attempt', async () => {
    const attempt = {
      attemptId: firstAttemptId,
      reason: 'initial' as const,
      status: 'failed' as const,
      createdAt: '2026-08-20T01:00:00.000Z',
      startedAt: '2026-08-20T01:00:01.000Z',
      finishedAt: '2026-08-20T01:01:00.000Z',
      failure: {
        code: 'PUBLICATION_INFRASTRUCTURE_UNAVAILABLE',
        classification: 'infrastructure',
        retryable: true,
        safeMessage: 'Publication infrastructure is unavailable',
      },
    } satisfies WorkshopPublicationStatusDataV1['attempts'][number];
    publication = {
      releasePublicationId,
      packageId: 'mod:pub_current.example',
      version: '1.0.0',
      status: 'failed',
      canRetry: true,
      retryAvailableAt: null,
      releaseId: null,
      attemptCount: 1,
      attempts: [attempt],
      createdAt: attempt.createdAt,
      updatedAt: attempt.finishedAt,
    };
    const view = render(<ReviewPublicationData releasePublicationId={releasePublicationId} />);
    fireEvent.click(screen.getByRole('button', { name: 'Retry publication' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm publication retry' }));
    expect(await screen.findByRole('button', { name: 'Publication retry scheduled' })).toBeDisabled();

    publication = { ...publication };
    view.rerender(<ReviewPublicationData releasePublicationId={releasePublicationId} />);
    expect(screen.getByRole('button', { name: 'Publication retry scheduled' })).toBeDisabled();

    publication = {
      ...publication,
      attemptCount: 2,
      attempts: [attempt, { ...attempt, attemptId: nextAttemptId, reason: 'manual_retry' }],
    };
    view.rerender(<ReviewPublicationData releasePublicationId={releasePublicationId} />);
    fireEvent.click(screen.getByRole('button', { name: 'Retry publication' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm publication retry' }));
    expect(await screen.findByRole('button', { name: 'Publication retry scheduled' })).toBeDisabled();
    expect(mocks.sendMutation).toHaveBeenCalledTimes(2);
    const originalId = mocks.sendMutation.mock.calls[0]![0].body.data.clientRequestId;
    const nextId = mocks.sendMutation.mock.calls[1]![0].body.data.clientRequestId;
    expect(originalId).toMatch(uuidV7Pattern);
    expect(nextId).toMatch(uuidV7Pattern);
    expect(nextId).not.toBe(originalId);
  });
});
