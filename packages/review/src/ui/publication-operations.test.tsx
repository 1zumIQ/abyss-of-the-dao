/** @vitest-environment jsdom */

import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import type { ReviewPublicationTaskV1 } from '@daoyuan/review/domain';

import { PublicationOperations } from './publication-operations';

const publicationId = '01890d57-02d8-7cc1-98a1-123456789a01';
const submissionId = '01890d57-02d8-7cc1-98a1-123456789a04';

const failedTask: ReviewPublicationTaskV1 = {
  operation: {
    releasePublicationId: publicationId,
    latestAttemptId: '01890d57-02d8-7cc1-98a1-123456789a02',
    packageId: `mod:pub_v1_${'a'.repeat(32)}.example`,
    packageType: 'mod',
    version: '1.0.0',
    status: 'failed',
    canRetry: true,
    failure: {
      code: 'PUBLICATION_INFRASTRUCTURE_UNAVAILABLE',
      safeMessage: 'Publication infrastructure is unavailable',
      classification: 'infrastructure',
      retryable: true,
    },
    createdAt: '2026-08-20T01:00:00.000Z',
    updatedAt: '2026-08-20T01:02:00.000Z',
  },
  approval: {
    submissionId,
    displayName: '雷劫重制',
    publisher: { publisherId: `pub_v1_${'a'.repeat(32)}`, displayName: '雷霆工作室', username: 'thunder' },
    decidedAt: '2026-08-20T00:59:00.000Z',
    reviewer: { publisherId: `pub_v1_${'c'.repeat(32)}`, displayName: '墨轩', username: 'moxuan' },
  },
};

describe('PublicationOperations', () => {
  it('names a task by its work and links it to the review that approved it', () => {
    render(<PublicationOperations
      operations={{ items: [failedTask], nextCursor: null }}
      hasPreviousPage={false}
      onNextPage={null}
      onPreviousPage={() => undefined}
      renderRetry={() => <button type="button">{"Retry publication"}</button>}
    />);

    const tasks = screen.getByRole('region', { name: "Publication tasks" });
    const row = within(tasks).getByRole('row', { name: /雷劫重制/u });
    expect(within(row).getByText('v1.0.0 · 雷霆工作室')).toBeVisible();
    expect(within(row).queryByText(failedTask.operation.packageId)).not.toBeInTheDocument();
    expect(within(row).getByRole('link', { name: /Approved by 墨轩/u }))
      .toHaveAttribute('href', `/workshop/review/submissions/${submissionId}`);
    expect(within(row).getByRole('link', { name: 'Publication record of 雷劫重制 v1.0.0' }))
      .toHaveAttribute('href', `/workshop/review/publications/${publicationId}`);
    expect(within(row).getByRole('button', { name: "Retry publication" })).toBeEnabled();
    // The board states the failure in one line under the status; the code rides in its title.
    expect(within(row).getByText(/ · can be retried$/u)).toBeVisible();
    expect(within(row).getByTitle(/PUBLICATION_INFRASTRUCTURE_UNAVAILABLE/u)).toBeInTheDocument();
  });

  it('names official DLC as official and opens the record from a phone row', () => {
    render(<PublicationOperations
      operations={{
        items: [{
          operation: {
            ...failedTask.operation,
            packageId: 'dlc:daoyuan.example',
            packageType: 'dlc',
            status: 'running',
            canRetry: false,
            failure: null,
          },
          approval: { ...failedTask.approval, displayName: '寒山雪境', publisher: null },
        }],
        nextCursor: null,
      }}
      hasPreviousPage={false}
      onNextPage={null}
      onPreviousPage={() => undefined}
      renderRetry={() => null}
    />);

    const phoneRows = screen.getByRole('list', { name: 'Publication tasks' });
    expect(within(phoneRows).getByRole('link', { name: /寒山雪境.*v1\.0\.0 · Official.*Publishing/u }))
      .toHaveAttribute('href', `/workshop/review/publications/${publicationId}`);
  });

  it('provides bounded forward and backward navigation', () => {
    const onNextPage = vi.fn();
    const onPreviousPage = vi.fn();
    render(<PublicationOperations
      hasPreviousPage
      onNextPage={onNextPage}
      onPreviousPage={onPreviousPage}
      operations={{ items: [], nextCursor: null }}
      renderRetry={() => null}
    />);

    expect(screen.getByText('No publication tasks need attention.')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: "Next page" }));
    fireEvent.click(screen.getByRole('button', { name: "Previous page" }));
    expect(onNextPage).toHaveBeenCalledOnce();
    expect(onPreviousPage).toHaveBeenCalledOnce();
  });
});
