/** @vitest-environment jsdom */

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { WorkshopMutationError } from '@daoyuan/workshop-client/shell/client-http';

import { ReleaseModerationAction } from './release-moderation-action';

const mocks = vi.hoisted(() => {
  return {
    readModelChanged: vi.fn(),
    sendMutation: vi.fn(),
    uuidV7: vi.fn(),
  };
});

vi.mock('uuid', () => ({ v7: mocks.uuidV7 }));
vi.mock('@daoyuan/workshop-client/shell/client-http', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@daoyuan/workshop-client/shell/client-http')>()),
  sendWorkshopMutation: mocks.sendMutation,
}));

const packageRecordId = '019b1022-8a8e-7a86-96e8-3d458ac39601';
const releaseId = '019b1022-8a8e-7a86-96e8-3d458ac39602';
const packageId = 'dlc:daoyuan.snow';
const mutationIds = [
  '019b1022-8a8e-7a86-96e8-3d458ac39603',
  '019b1022-8a8e-7a86-96e8-3d458ac39604',
] as const;
const work = { title: '雪域扩展', publisherName: '清风' } as const;
const targetLabel = `${work.title} v1.2.3`;

function releaseOutcome(input: Readonly<{
  availability?: 'available' | 'yanked';
  availabilityRevision?: number;
  availabilityUpdatedAt?: string;
  mutationId?: string;
  packageRecordId?: string;
}> = {}) {
  const availability = input.availability ?? 'yanked';
  const availabilityUpdatedAt = input.availabilityUpdatedAt
    ?? '2026-07-19T01:00:00.000Z';
  return {
    schemaVersion: 1 as const,
    data: {
      mutationId: input.mutationId ?? mutationIds[0],
      changed: true,
      state: {
        packageRecordId: input.packageRecordId ?? packageRecordId,
        packageId,
        releaseId,
        version: '1.2.3',
        publishedAt: '2026-07-19T00:00:00.000Z',
        availability,
        availabilityRevision: input.availabilityRevision ?? 1,
        availabilityUpdatedAt,
        yankedAt: availability === 'yanked' ? availabilityUpdatedAt : null,
      },
    },
  };
}

function renderAction() {
  return render(
    <ReleaseModerationAction
      availability="available"
      availabilityRevision={0}
      availabilityUpdatedAt="2026-07-19T00:00:00.000Z"
      onReadModelChanged={mocks.readModelChanged}
      packageId={packageId}
      packageRecordId={packageRecordId}
      publishedAt="2026-07-01T00:00:00.000Z"
      releaseId={releaseId}
      version="1.2.3"
      work={work}
    />,
  );
}

function openAndFill(reason = 'Security review') {
  fireEvent.click(screen.getByRole('button', { name: `Withdraw ${targetLabel}` }));
  const textarea = screen.getByRole('textbox', { name: "Withdrawal reason" });
  fireEvent.change(textarea, { target: { value: reason } });
  return textarea;
}

function submit() {
  fireEvent.click(screen.getByRole('button', { name: `Confirm withdrawal ${targetLabel}` }));
}

beforeEach(() => {
  mocks.uuidV7.mockReset();
  mutationIds.forEach((id) => mocks.uuidV7.mockReturnValueOnce(id));
  mocks.sendMutation.mockReset();
  mocks.readModelChanged.mockReset();
});

describe('ReleaseModerationAction', () => {
  it('reuses its mutation ID only while the exact outcome is unknown', async () => {
    mocks.sendMutation
      .mockRejectedValueOnce(new WorkshopMutationError('结果未知', null, null, true))
      .mockResolvedValueOnce(releaseOutcome());
    renderAction();
    openAndFill();
    expect(screen.getByRole('dialog')).toHaveAccessibleName(`Withdraw ${targetLabel}?`);
    expect(screen.getByRole('heading', { name: `Withdraw ${targetLabel}?` })).toBeVisible();

    submit();
    await screen.findByText('The network connection failed and the outcome is unconfirmed. Retry with the same content.');
    submit();
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    expect(mocks.sendMutation.mock.calls[1]?.[0].body)
      .toEqual(mocks.sendMutation.mock.calls[0]?.[0].body);
    expect(mocks.sendMutation.mock.calls[0]?.[0]).toMatchObject({
      pathname: `/workshop/api/admin/packages/${packageRecordId}/releases/${releaseId}`,
      method: 'DELETE',
      body: {
        schemaVersion: 1,
        data: {
          mutationId: mutationIds[0],
          expectedAvailability: 'available',
          expectedAvailabilityRevision: 0,
        },
      },
    });
  });

  it('closes on conflict and requires an explicit confirmation of refreshed state', async () => {
    mocks.sendMutation
      .mockRejectedValueOnce(new WorkshopMutationError(
        'conflict',
        409,
        'RELEASE_STATE_CONFLICT',
      ))
      .mockResolvedValueOnce(releaseOutcome({
        availability: 'available',
        availabilityRevision: 2,
        availabilityUpdatedAt: '2026-07-19T02:00:00.000Z',
        mutationId: mutationIds[1],
      }));
    const view = renderAction();
    openAndFill();

    submit();
    await screen.findByText("The version state changed. Load the latest state and confirm again.");
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(mocks.sendMutation).toHaveBeenCalledTimes(1);

    view.rerender(
      <ReleaseModerationAction
        availability="yanked"
        availabilityRevision={1}
        availabilityUpdatedAt="2026-07-19T01:00:00.000Z"
        onReadModelChanged={mocks.readModelChanged}
        packageId={packageId}
        packageRecordId={packageRecordId}
        publishedAt="2026-07-01T00:00:00.000Z"
        releaseId={releaseId}
        version="1.2.3"
        work={work}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: `Restore ${targetLabel}` }));
    fireEvent.change(screen.getByRole('textbox', { name: "Restoration reason" }), {
      target: { value: 'Appeal accepted' },
    });
    fireEvent.click(screen.getByRole('button', {
      name: `Confirm restoration ${targetLabel}`,
    }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    expect(mocks.sendMutation.mock.calls[0]?.[0].body.data.mutationId)
      .toBe(mutationIds[0]);
    expect(mocks.sendMutation.mock.calls[1]?.[0]).toMatchObject({
      body: {
        data: {
          expectedAvailability: 'yanked',
          expectedAvailabilityRevision: 1,
          mutationId: mutationIds[1],
        },
      },
      method: 'POST',
      pathname:
        `/workshop/api/admin/packages/${packageRecordId}/releases/${releaseId}/restore`,
    });
    expect(mocks.readModelChanged).toHaveBeenCalledTimes(2);
  });

  it('keeps the reason description/error accessible and prevents duplicate submits', async () => {
    let settle!: (value: ReturnType<typeof releaseOutcome>) => void;
    mocks.sendMutation.mockImplementationOnce(() => new Promise((resolve) => {
      settle = resolve;
    }));
    renderAction();
    const textarea = openAndFill('  Cafe\u0301\r\nreview  ');
    const button = screen.getByRole('button', { name: `Confirm withdrawal ${targetLabel}` });

    expect(screen.getByRole('dialog')).toHaveAccessibleDescription(
      /files are kept/u,
    );
    expect(textarea).toHaveAccessibleDescription(/reason will be saved/u);
    fireEvent.click(button);
    fireEvent.submit(button.closest('form') as HTMLFormElement);
    expect(mocks.sendMutation).toHaveBeenCalledTimes(1);
    expect(mocks.sendMutation.mock.calls[0]?.[0].body.data.reason).toBe('Café\nreview');
    expect(button).toBeDisabled();

    settle(releaseOutcome());
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('keeps a committed result when the projection refresh fails', async () => {
    mocks.sendMutation.mockResolvedValueOnce(releaseOutcome());
    mocks.readModelChanged.mockRejectedValueOnce(new Error('refresh unavailable'));
    renderAction();
    openAndFill();

    submit();

    expect(await screen.findByText(
      "Version status saved. Refresh to check the latest result.",
    )).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('keeps its mutation ID when a valid success belongs to another target', async () => {
    mocks.sendMutation
      .mockResolvedValueOnce(releaseOutcome({ packageRecordId: mutationIds[1] }))
      .mockResolvedValueOnce(releaseOutcome());
    renderAction();
    openAndFill();

    submit();
    await screen.findByText("The returned state differs from the current request. Reload the latest state to confirm the outcome.");
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(mocks.readModelChanged).toHaveBeenCalledTimes(1);

    openAndFill();
    submit();
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    expect(mocks.sendMutation.mock.calls[1]?.[0].body)
      .toEqual(mocks.sendMutation.mock.calls[0]?.[0].body);
    expect(mocks.readModelChanged).toHaveBeenCalledTimes(2);
  });
});
