/** @vitest-environment jsdom */

import { translate, type MessageParameters } from '@daoyuan/i18n/core';
import { workshopDataMismatch } from '@daoyuan/workshop-client/data';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { WorkshopMutationError } from '@daoyuan/workshop-client/shell/client-http';
import { workshopShellMessages } from '@daoyuan/workshop-client/testing/messages';

import { messages } from '../work-messages';
import { messages as sharedMessages } from '../shared-messages';
import { ReleaseModerationAction } from './release-moderation-action';

const t = (key: keyof typeof messages.en, parameters?: MessageParameters) =>
  translate(messages, 'en', key, parameters);
const tShared = (key: keyof typeof sharedMessages.en, parameters?: MessageParameters) =>
  translate(sharedMessages, 'en', key, parameters);
const tShell = (key: keyof typeof workshopShellMessages.en) => translate(workshopShellMessages, 'en', key);
const RELEASE_CONFLICT = tShared('conflictmessages.theVersionStateChangedLoadTheLatestStateAnd');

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

const actionProps = {
  availability: 'available',
  availabilityRevision: 0,
  availabilityUpdatedAt: '2026-07-19T00:00:00.000Z',
  onReadModelChanged: mocks.readModelChanged,
  packageId,
  packageRecordId,
  publishedAt: '2026-07-01T00:00:00.000Z',
  releaseId,
  version: '1.2.3',
  work,
} as const satisfies ComponentProps<typeof ReleaseModerationAction>;

function renderAction(props: Partial<ComponentProps<typeof ReleaseModerationAction>> = {}) {
  return render(<ReleaseModerationAction {...actionProps} {...props} />);
}

const confirmWithdrawal = () => screen.getByRole<HTMLButtonElement>('button', {
  name: `${t('releasemoderationaction.confirmWithdrawal')} ${targetLabel}`,
});

function openAndFill(reason = 'Security review') {
  fireEvent.click(screen.getByRole('button', { name: `${t('releasemoderationaction.withdraw')} ${targetLabel}` }));
  const textarea = screen.getByRole('textbox', { name: t('releasemoderationaction.withdrawalReason') });
  fireEvent.change(textarea, { target: { value: reason } });
  return textarea;
}

function submit() {
  fireEvent.click(confirmWithdrawal());
}

/** A withdrawal the server refuses because the version changed meanwhile. */
async function withdrawIntoConflict() {
  mocks.sendMutation
    .mockRejectedValueOnce(new WorkshopMutationError('conflict', 409, 'RELEASE_STATE_CONFLICT'))
    .mockResolvedValueOnce(releaseOutcome({
      availability: 'available',
      availabilityRevision: 2,
      availabilityUpdatedAt: '2026-07-19T02:00:00.000Z',
      mutationId: mutationIds[1],
    }));
  const view = renderAction();
  openAndFill();
  submit();
  await screen.findByText(RELEASE_CONFLICT);
  return view;
}

beforeEach(() => {
  mocks.uuidV7.mockReset();
  mutationIds.forEach((id) => mocks.uuidV7.mockReturnValueOnce(id));
  mocks.sendMutation.mockReset();
  mocks.readModelChanged.mockReset();
});

describe('ReleaseModerationAction', () => {
  it('names the version it withdraws in the dialog title', () => {
    renderAction();
    openAndFill();

    const title = t('releasemoderationaction.withdrawVersionTitle', { value1: targetLabel });
    expect(screen.getByRole('dialog')).toHaveAccessibleName(title);
    expect(screen.getByRole('heading', { name: title })).toBeVisible();
  });

  it('reuses its mutation ID only while the exact outcome is unknown', async () => {
    mocks.sendMutation
      .mockRejectedValueOnce(new WorkshopMutationError('结果未知', null, null, true))
      .mockResolvedValueOnce(releaseOutcome());
    renderAction();
    openAndFill();

    submit();
    await screen.findByText(tShell('mutationfailure.networkUnconfirmed'));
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

  it('closes on a state conflict without sending again', async () => {
    await withdrawIntoConflict();

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(mocks.sendMutation).toHaveBeenCalledTimes(1);
  });

  it('requires an explicit confirmation of the refreshed state with a new mutation ID', async () => {
    const view = await withdrawIntoConflict();

    view.rerender(
      <ReleaseModerationAction
        {...actionProps}
        availability="yanked"
        availabilityRevision={1}
        availabilityUpdatedAt="2026-07-19T01:00:00.000Z"
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: `${t('packagemoderationaction.restore')} ${targetLabel}` }));
    fireEvent.change(screen.getByRole('textbox', { name: t('packagemoderationaction.restorationReason') }), {
      target: { value: 'Appeal accepted' },
    });
    fireEvent.click(screen.getByRole('button', {
      name: `${t('packagemoderationaction.confirmRestoration')} ${targetLabel}`,
    }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    expect(mocks.sendMutation.mock.calls[0]?.[0].body.data.mutationId).toBe(mutationIds[0]);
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

  it('describes the dialog and the reason field', () => {
    renderAction();
    const textarea = openAndFill();

    expect(screen.getByRole('dialog')).toHaveAccessibleDescription(
      expect.stringContaining(t('releasemoderationaction.thisActionChangesOnlyWhetherThisVersionIsPublic')),
    );
    expect(textarea).toHaveAccessibleDescription(
      expect.stringContaining(t('packagemoderationaction.submissionChecksTheContentStateShownOnThisPage')),
    );
  });

  it('sends one normalized reason and suppresses a second submit while the first is in flight', async () => {
    let settle!: (value: ReturnType<typeof releaseOutcome>) => void;
    mocks.sendMutation.mockImplementationOnce(() => new Promise((resolve) => {
      settle = resolve;
    }));
    renderAction();
    openAndFill('  Café\r\nreview  ');
    const button = confirmWithdrawal();

    fireEvent.click(button);
    // A second submission of the form itself, as a keyboard submit would send it.
    fireEvent.submit(button.form!);

    expect(mocks.sendMutation).toHaveBeenCalledTimes(1);
    expect(mocks.sendMutation.mock.calls[0]?.[0].body.data.reason).toBe('Café\nreview');
    expect(button).toBeDisabled();
    settle(releaseOutcome());
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('keeps a committed result when the projection refresh fails', async () => {
    mocks.sendMutation.mockResolvedValueOnce(releaseOutcome());
    mocks.readModelChanged.mockRejectedValueOnce(workshopDataMismatch('refresh unavailable', { subsystem: 'administration', operation: 'list_packages' }));
    renderAction();
    openAndFill();

    submit();

    expect(await screen.findByText(t('releasemoderationaction.versionStatusSavedButTheLatestAdministrationDataCould')))
      .toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('keeps its mutation ID when a valid success belongs to another target', async () => {
    mocks.sendMutation
      .mockResolvedValueOnce(releaseOutcome({ packageRecordId: mutationIds[1] }))
      .mockResolvedValueOnce(releaseOutcome());
    renderAction();
    openAndFill();
    submit();
    await screen.findByText(tShell('mutationfailure.outcomeMismatch'));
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
