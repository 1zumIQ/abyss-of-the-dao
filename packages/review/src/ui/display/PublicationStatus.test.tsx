/** @vitest-environment jsdom */

import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { PublicationStatus } from './PublicationStatus';

describe('PublicationStatus', () => {
  it('shows the recorded Workflow failure and allows a new attempt', () => {
    render(<PublicationStatus publication={{
      releasePublicationId: '01890d57-02d8-7cc1-98a1-123456789a01',
      packageId: 'mod:pub_current.example',
      version: '1.0.0',
      status: 'failed',
      canRetry: true,
      releaseId: null,
      attemptCount: 1,
      attempts: [{
        attemptId: '01890d57-02d8-7cc1-98a1-123456789a02',
        reason: 'initial',
        status: 'failed',
        createdAt: '2026-08-20T01:00:00.000Z',
        startedAt: '2026-08-20T01:00:01.000Z',
        finishedAt: '2026-08-20T01:02:00.000Z',
        failure: {
          code: 'PUBLICATION_WORKFLOW_TERMINATED_UNSETTLED',
          classification: 'infrastructure',
          retryable: true,
          safeMessage: 'The publication Workflow ended before settling the attempt',
        },
      }],
      createdAt: '2026-08-20T01:00:00.000Z',
      updatedAt: '2026-08-20T01:02:00.000Z',
    }} />);

    expect(screen.getByRole('alert')).toHaveTextContent(
      'PUBLICATION_WORKFLOW_TERMINATED_UNSETTLED',
    );
    const status = screen.getByRole('region', { name: 'Publication status' });
    expect(status).toHaveTextContent('Publication failed');
    expect(status).toHaveTextContent('Retry allowed');
  });

});
