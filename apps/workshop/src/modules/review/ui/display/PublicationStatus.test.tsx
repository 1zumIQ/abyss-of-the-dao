/** @vitest-environment jsdom */

import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { PublicationStatus } from './PublicationStatus';

describe('PublicationStatus', () => {
  it('shows an expired running attempt as interrupted and retryable', () => {
    render(<PublicationStatus publication={{
      releasePublicationId: '01890d57-02d8-7cc1-98a1-123456789a01',
      packageId: 'mod:pub_current.example',
      version: '1.0.0',
      status: 'running',
      canRetry: true,
      retryAvailableAt: null,
      releaseId: null,
      attemptCount: 1,
      attempts: [{
        attemptId: '01890d57-02d8-7cc1-98a1-123456789a02',
        reason: 'initial',
        status: 'running',
        createdAt: '2026-08-20T01:00:00.000Z',
        startedAt: '2026-08-20T01:00:01.000Z',
        finishedAt: null,
        failure: null,
      }],
      createdAt: '2026-08-20T01:00:00.000Z',
      updatedAt: '2026-08-20T01:02:00.000Z',
    }} />);

    expect(screen.getByRole('alert')).toHaveTextContent(
      'PUBLICATION_EXECUTION_LEASE_EXPIRED',
    );
    const status = screen.getByRole('region', { name: '发布状态' });
    expect(status).toHaveTextContent('等待重试');
    expect(status).toHaveTextContent('允许重试');
  });

  it('keeps an expired execution waiting until its Registry lease ends', () => {
    const retryAvailableAt = '2026-08-20T01:12:00.000Z';
    render(<PublicationStatus publication={{
      releasePublicationId: '01890d57-02d8-7cc1-98a1-123456789a01',
      packageId: 'mod:pub_current.example',
      version: '1.0.0',
      status: 'running',
      canRetry: false,
      retryAvailableAt,
      releaseId: null,
      attemptCount: 1,
      attempts: [{
        attemptId: '01890d57-02d8-7cc1-98a1-123456789a02',
        reason: 'initial',
        status: 'running',
        createdAt: '2026-08-20T01:00:00.000Z',
        startedAt: '2026-08-20T01:00:01.000Z',
        finishedAt: null,
        failure: null,
      }],
      createdAt: '2026-08-20T01:00:00.000Z',
      updatedAt: '2026-08-20T01:02:00.000Z',
    }} />);

    expect(screen.getByRole('alert')).toHaveTextContent(
      'PUBLICATION_EXECUTION_LEASE_EXPIRED',
    );
    expect(screen.getByLabelText('可重试时间')).toHaveAttribute(
      'datetime',
      retryAvailableAt,
    );
    expect(screen.queryByText('允许重试')).not.toBeInTheDocument();
  });
});
