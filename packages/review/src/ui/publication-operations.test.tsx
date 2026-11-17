/** @vitest-environment jsdom */

import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import type { ReviewPublicationTaskV1 } from '@daoyuan/review/domain';

import { translate, type MessageParameters } from '@daoyuan/i18n/core';
import { reviewDisplayMessages } from '@daoyuan/review/testing/messages';
import { workshopShellMessages } from '@daoyuan/workshop-client/testing/messages';

import { messages } from './messages';
import { PublicationOperations } from './publication-operations';

const t = (key: keyof typeof messages.en, parameters?: MessageParameters) => (
  translate(messages, 'en', key, parameters)
);
const shell = (key: keyof typeof workshopShellMessages.en) => translate(workshopShellMessages, 'en', key);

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
  function renderFailedTask() {
    render(<PublicationOperations
      operations={{ items: [failedTask], nextCursor: null }}
      hasPreviousPage={false}
      onNextPage={null}
      onPreviousPage={() => undefined}
      renderRetry={() => <button type="button">Retry this task</button>}
    />);
    const tasks = screen.getByRole('region', { name: t('publicationoperations.publicationTasks') });
    return within(tasks).getByRole('row', { name: /雷劫重制/u });
  }

  it('names a task by its work, version and publisher, without the package ID', () => {
    const row = renderFailedTask();

    expect(within(row).getByText(t('publicationoperations.versionBy', { value1: '1.0.0', value2: '雷霆工作室' }))).toBeVisible();
    expect(within(row).queryByText(failedTask.operation.packageId)).not.toBeInTheDocument();
  });

  it('links a task to the review that approved it and to its publication record', () => {
    const row = renderFailedTask();

    expect(within(row).getByRole('link', { name: /墨轩/u }))
      .toHaveAttribute('href', `/workshop/review/submissions/${submissionId}`);
    expect(within(row).getByRole('link', { name: t('publicationoperations.publicationRecordOf', { value1: '雷劫重制 v1.0.0' }) }))
      .toHaveAttribute('href', `/workshop/review/publications/${publicationId}`);
  });

  it('states a failure in one line with its code in the title, beside the retry the page supplies', () => {
    const row = renderFailedTask();

    expect(within(row).getByText(new RegExp(` · ${t('publicationoperations.canBeRetried')}$`, 'u'))).toBeVisible();
    expect(within(row).getByTitle(/PUBLICATION_INFRASTRUCTURE_UNAVAILABLE/u)).toBeInTheDocument();
    expect(within(row).getByRole('button', { name: 'Retry this task' })).toBeEnabled();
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

    const phoneRows = screen.getByRole('list', { name: t('publicationoperations.publicationTasks') });
    expect(within(phoneRows).getByRole('link', {
      name: new RegExp(`寒山雪境.*${t('publicationoperations.versionBy', {
        value1: '1\\.0\\.0',
        value2: t('publicationoperations.official'),
      })}.*${translate(reviewDisplayMessages, 'en', 'statuspresentation.publishing')}`, 'u'),
    }))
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

    expect(screen.getByText(t('publicationoperations.noPublicationTasksNeedAttention'))).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: shell('pagerlabels.nextPage') }));
    fireEvent.click(screen.getByRole('button', { name: shell('pagerlabels.previousPage') }));
    expect(onNextPage).toHaveBeenCalledOnce();
    expect(onPreviousPage).toHaveBeenCalledOnce();
  });
});
