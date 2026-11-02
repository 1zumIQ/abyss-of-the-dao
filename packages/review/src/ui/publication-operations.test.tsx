/** @vitest-environment jsdom */

import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { PublicationOperations } from './publication-operations';

describe('PublicationOperations', () => {
  it('distinguishes an expired execution lease from ordinary running work', () => {
    render(<PublicationOperations
      operations={{
        items: [false, true].map((canRetry, index) => ({
          releasePublicationId: `01890d57-02d8-7cc1-98a1-123456789a0${index}`,
          latestAttemptId: '01890d57-02d8-7cc1-98a1-123456789a02',
          packageId: 'mod:pub_current.example',
          packageType: 'mod',
          version: '1.0.0',
          status: 'running',
          canRetry,
          retryAvailableAt: null,
          failure: null,
          createdAt: '2026-08-20T01:00:00.000Z',
          updatedAt: '2026-08-20T01:02:00.000Z',
        })),
        nextCursor: null,
      }}
      hasPreviousPage={false}
      onNextPage={null}
      onPreviousPage={() => undefined}
      renderRetry={() => <button type="button">{"Retry publication"}</button>}
    />);

    const [running, interrupted] = screen.getAllByRole('listitem');
    expect(within(running!).getByText('Publishing')).toBeVisible();
    expect(within(running!).queryByRole('alert')).not.toBeInTheDocument();
    expect(within(interrupted!).getByRole('alert')).toHaveTextContent(
      'PUBLICATION_EXECUTION_LEASE_EXPIRED',
    );
    expect(within(interrupted!).getByText('Awaiting retry')).toBeVisible();
  });

  it('exposes a failed publication, its safe evidence, detail, and retry action', () => {
    render(<PublicationOperations
      operations={{
        items: [{
          releasePublicationId: '01890d57-02d8-7cc1-98a1-123456789a01',
          latestAttemptId: '01890d57-02d8-7cc1-98a1-123456789a02',
          packageId: 'mod:pub_current.example',
          packageType: 'mod',
          version: '1.0.0',
          status: 'failed',
          canRetry: true,
          retryAvailableAt: null,
          failure: {
            code: 'PUBLICATION_IMAGE_INTEGRITY_FAILED',
            safeMessage: 'A frozen publication image failed integrity verification',
            classification: 'source_integrity',
            retryable: false,
          },
          createdAt: '2026-08-20T01:00:00.000Z',
          updatedAt: '2026-08-20T01:02:00.000Z',
        }],
        nextCursor: null,
      }}
      hasPreviousPage={false}
      onNextPage={null}
      onPreviousPage={() => undefined}
      renderRetry={() => <button type="button">{"Retry publication"}</button>}
    />);

    expect(screen.getByRole('region', { name: "Publication tasks" })).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent(/image failed integrity checks/iu);
    expect(screen.getByRole('alert')).toHaveTextContent('PUBLICATION_IMAGE_INTEGRITY_FAILED');
    expect(screen.getByRole('alert')).toHaveTextContent('Not retryable');
    expect(screen.queryByText('A frozen publication image failed integrity verification')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: "View details" })).toHaveAttribute(
      'href',
      '/workshop/review/publications/01890d57-02d8-7cc1-98a1-123456789a01',
    );
    expect(screen.getByRole('button', { name: "Retry publication" })).toBeEnabled();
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

    fireEvent.click(screen.getByRole('button', { name: "Next page" }));
    fireEvent.click(screen.getByRole('button', { name: "Previous page" }));
    expect(onNextPage).toHaveBeenCalledOnce();
    expect(onPreviousPage).toHaveBeenCalledOnce();
  });
});
