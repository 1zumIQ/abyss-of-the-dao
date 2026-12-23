/** @vitest-environment jsdom */

import { diagnosticsMessages } from '@daoyuan/ui/messages';
import { translate, type MessageParameters } from '@daoyuan/i18n/core';
import { workshopDataMismatch } from '@daoyuan/workshop-client/data';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { WorkshopMutationError } from '@daoyuan/workshop-client/shell/client-http';
import { workshopShellMessages } from '@daoyuan/workshop-client/testing/messages';

import { messages } from '../work-messages';
import { messages as sharedMessages } from '../shared-messages';
import { PackageModerationAction } from './package-moderation-action';

const t = (key: keyof typeof messages.en, parameters?: MessageParameters) =>
  translate(messages, 'en', key, parameters);
const tShared = (key: keyof typeof sharedMessages.en, parameters?: MessageParameters) =>
  translate(sharedMessages, 'en', key, parameters);
const tShell = (key: keyof typeof workshopShellMessages.en) => translate(workshopShellMessages, 'en', key);
const PACKAGE_CONFLICT = tShared('conflictmessages.thePackageStateChangedLoadTheLatestStateAnd');
// The diagnostics disclosure's own words live in @daoyuan/ui, which exports no catalog.
const DIAGNOSTICS = 'Diagnostics';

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

const packageRecordId = '019b1022-8a8e-7a86-96e8-3d458ac39501';
const packageId = 'dlc:daoyuan.snow';
const work = {
  title: '雪域扩展',
  publisherName: null,
  packageType: 'dlc',
  latestVersion: '1.2.0',
  releaseCount: 3,
} as const;
const mutationIds = [
  '019b1022-8a8e-7a86-96e8-3d458ac39502',
  '019b1022-8a8e-7a86-96e8-3d458ac39503',
  '019b1022-8a8e-7a86-96e8-3d458ac39504',
] as const;

function packageOutcome(input: Readonly<{
  availability?: 'available' | 'withdrawn';
  availabilityRevision?: number;
  availabilityUpdatedAt?: string;
  mutationId?: string;
  packageRecordId?: string;
}> = {}) {
  const availability = input.availability ?? 'withdrawn';
  const availabilityUpdatedAt = input.availabilityUpdatedAt
    ?? '2026-07-19T01:00:00.000Z';
  return {
    schemaVersion: 1 as const,
    data: {
      sourceCommandSchemaVersion: 1 as const,
      mutationId: input.mutationId ?? mutationIds[0],
      changed: true,
      state: {
        packageRecordId: input.packageRecordId ?? packageRecordId,
        packageId,
        availability,
        availabilityRevision: input.availabilityRevision ?? 9,
        availabilityUpdatedAt,
        deletedAt: availability === 'withdrawn' ? availabilityUpdatedAt : null,
        updatedAt: availabilityUpdatedAt,
      },
    },
  };
}

const actionProps = {
  availability: 'available',
  availabilityRevision: 8,
  availabilityUpdatedAt: '2026-07-19T00:00:00.000Z',
  onReadModelChanged: mocks.readModelChanged,
  packageId,
  packageRecordId,
  work,
} as const satisfies ComponentProps<typeof PackageModerationAction>;

function renderAction(props: Partial<ComponentProps<typeof PackageModerationAction>> = {}) {
  return render(<PackageModerationAction {...actionProps} {...props} />);
}

const unlistTrigger = () => screen.getByRole('button', { name: `${t('packagemoderationaction.unlist')} ${work.title}` });
const confirmUnlisting = () => screen.getByRole<HTMLButtonElement>('button', {
  name: `${t('packagemoderationaction.confirmUnlisting')} ${work.title}`,
});

function openAndFill(reason = 'Policy violation') {
  fireEvent.click(unlistTrigger());
  const textarea = screen.getByRole('textbox', { name: t('packagemoderationaction.unlistingReason') });
  fireEvent.change(textarea, { target: { value: reason } });
  return textarea;
}

function submit() {
  fireEvent.click(confirmUnlisting());
}

/** Two sends whose outcome stays unknown: a lost network answer, then an incomplete one. */
async function submitTwiceWithUnknownOutcomes() {
  mocks.sendMutation
    .mockRejectedValueOnce(new WorkshopMutationError(
      tShell('mutationfailure.networkUnconfirmed'),
      null,
      null,
      true,
    ))
    .mockRejectedValueOnce(new WorkshopMutationError(
      tShell('mutationfailure.incompleteState'),
      200,
      null,
      true,
      null,
      undefined,
      'response-incompatible',
    ))
    .mockResolvedValueOnce(packageOutcome({ mutationId: mutationIds[1] }));
  renderAction();
  const textarea = openAndFill();
  submit();
  await screen.findByText(tShell('mutationfailure.networkUnconfirmed'));
  submit();
  await screen.findByText(tShell('mutationfailure.incompleteState'));
  return textarea;
}

beforeEach(() => {
  mocks.uuidV7.mockReset();
  mutationIds.forEach((mutationId) => mocks.uuidV7.mockReturnValueOnce(mutationId));
  mocks.sendMutation.mockReset();
  mocks.readModelChanged.mockReset();
});

describe('PackageModerationAction while the data is stale', () => {
  it('closes an open dialog and disables its trigger', () => {
    const view = renderAction();
    openAndFill();
    expect(screen.getByRole('dialog'))
      .toHaveAccessibleName(t('packagemoderationaction.unlistPackage', { value1: work.title }));

    view.rerender(<PackageModerationAction {...actionProps} disabled />);

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(unlistTrigger()).toBeDisabled();
  });

  it('enables the trigger again without reopening the dialog once the data is fresh', () => {
    const view = renderAction();
    openAndFill();
    view.rerender(<PackageModerationAction {...actionProps} disabled />);

    view.rerender(<PackageModerationAction {...actionProps} />);

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(unlistTrigger()).toBeEnabled();
  });
});

describe('PackageModerationAction mutation IDs', () => {
  it('reuses the v1 mutation ID while a retry outcome is unknown', async () => {
    await submitTwiceWithUnknownOutcomes();

    const firstBody = mocks.sendMutation.mock.calls[0]?.[0].body;
    expect(firstBody).toMatchObject({
      schemaVersion: 1,
      data: {
        mutationId: mutationIds[0],
        expectedAvailability: 'available',
        expectedAvailabilityRevision: 8,
        expectedAvailabilityUpdatedAt: '2026-07-19T00:00:00.000Z',
      },
    });
    expect(mocks.sendMutation.mock.calls[1]?.[0].body).toEqual(firstBody);
  });

  it('takes a new mutation ID once the reason changes', async () => {
    const textarea = await submitTwiceWithUnknownOutcomes();

    fireEvent.change(textarea, { target: { value: 'Different reason' } });
    submit();

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(mocks.sendMutation.mock.calls[2]?.[0].body).toMatchObject({
      data: { mutationId: mutationIds[1], reason: 'Different reason' },
    });
  });

  it('keeps its mutation ID when a valid success belongs to another target', async () => {
    mocks.sendMutation
      .mockResolvedValueOnce(packageOutcome({ packageRecordId: mutationIds[1] }))
      .mockResolvedValueOnce(packageOutcome());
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

describe('PackageModerationAction conflicts', () => {
  it('closes after a state conflict and reloads the read model', async () => {
    mocks.sendMutation.mockRejectedValueOnce(new WorkshopMutationError('conflict', 409, 'PACKAGE_STATE_CONFLICT'));
    renderAction();
    openAndFill();

    submit();

    expect(await screen.findByText(PACKAGE_CONFLICT)).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(mocks.sendMutation).toHaveBeenCalledTimes(1);
    expect(mocks.readModelChanged).toHaveBeenCalledTimes(1);
  });

  it('requires an explicit confirmation of the refreshed state with a new mutation ID', async () => {
    mocks.sendMutation
      .mockRejectedValueOnce(new WorkshopMutationError('conflict', 409, 'PACKAGE_STATE_CONFLICT'))
      .mockResolvedValueOnce(packageOutcome({
        availability: 'available',
        availabilityRevision: 10,
        availabilityUpdatedAt: '2026-07-19T02:00:00.000Z',
        mutationId: mutationIds[1],
      }));
    const view = renderAction();
    openAndFill();
    submit();
    await screen.findByText(PACKAGE_CONFLICT);

    view.rerender(
      <PackageModerationAction
        {...actionProps}
        availability="withdrawn"
        availabilityRevision={9}
        availabilityUpdatedAt="2026-07-19T01:00:00.000Z"
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: `${t('packagemoderationaction.restore')} ${work.title}` }));
    fireEvent.change(screen.getByRole('textbox', { name: t('packagemoderationaction.restorationReason') }), {
      target: { value: 'Appeal accepted' },
    });
    fireEvent.click(screen.getByRole('button', {
      name: `${t('packagemoderationaction.confirmRestoration')} ${work.title}`,
    }));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(mocks.sendMutation.mock.calls[0]?.[0].body.data.mutationId).toBe(mutationIds[0]);
    expect(mocks.sendMutation.mock.calls[1]?.[0]).toMatchObject({
      body: {
        data: {
          expectedAvailability: 'withdrawn',
          expectedAvailabilityRevision: 9,
          mutationId: mutationIds[1],
        },
      },
      method: 'POST',
      pathname: `/workshop/api/admin/packages/${packageRecordId}/restore`,
    });
  });

  it('keeps the failure details of a state conflict while reloading', async () => {
    const failureId = '0b6f1f8e-3c55-4c8f-9d3e-2f6a1b7c9d10';
    mocks.sendMutation.mockRejectedValueOnce(new WorkshopMutationError('conflict', 409, 'PACKAGE_STATE_CONFLICT', false, failureId));
    renderAction();
    openAndFill();
    submit();
    await screen.findByText(PACKAGE_CONFLICT);

    fireEvent.click(screen.getByText(DIAGNOSTICS));

    // The support report's lines are a fixed format support reads.
    expect(screen.getByText(new RegExp(`Diagnostic ID: ${failureId}`, 'u')))
      .toHaveTextContent('Code: PACKAGE_STATE_CONFLICT');
  });

  it('closes and announces a mutation-ID conflict for explicit reconfirmation', async () => {
    mocks.sendMutation.mockRejectedValueOnce(new WorkshopMutationError('conflict', 409, 'MUTATION_ID_CONFLICT'));
    renderAction();
    openAndFill();

    submit();

    const error = await screen.findByText(tShared('conflictmessages.thisRequestIdentifierWasUsedByAnotherActionConfirm'));
    expect(error).toHaveAttribute('aria-live', 'polite');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(mocks.readModelChanged).toHaveBeenCalledTimes(1);
  });
});

describe('PackageModerationAction outcomes', () => {
  it('closes on success, invalidates its read model, and announces pending synchronization', async () => {
    mocks.sendMutation.mockResolvedValueOnce(packageOutcome());
    renderAction();
    openAndFill();

    submit();

    expect(await screen.findByText(t('packagemoderationaction.statusRegisteredPublicDirectorySyncPending')))
      .toHaveAttribute('aria-live', 'polite');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(mocks.readModelChanged).toHaveBeenCalledTimes(1);
  });

  it('sends the reason trimmed, normalized and with plain line breaks', async () => {
    mocks.sendMutation.mockResolvedValueOnce(packageOutcome());
    renderAction();
    openAndFill('  Café\r\nreview  ');

    submit();

    await waitFor(() => expect(mocks.sendMutation).toHaveBeenCalledWith(expect.objectContaining({
      body: expect.objectContaining({
        data: expect.objectContaining({ reason: 'Café\nreview' }),
      }),
    })));
  });

  it('keeps a committed result when the projection refresh fails', async () => {
    mocks.sendMutation.mockResolvedValueOnce(packageOutcome());
    mocks.readModelChanged.mockRejectedValueOnce(workshopDataMismatch('refresh unavailable', { subsystem: 'administration', operation: 'list_packages' }));
    renderAction();
    openAndFill();

    submit();

    expect(await screen.findByText(t('packagemoderationaction.statusRegisteredButTheLatestAdministrationDataCouldNot')))
      .toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.queryByText(t('packagemoderationaction.contentStatusCouldNotBeChangedCheckTheReason')))
      .not.toBeInTheDocument();
  });

  it('keeps a server failure ID copyable without marking the reason invalid', async () => {
    const failureId = '0b6f1f8e-3c55-4c8f-9d3e-2f6a1b7c9d10';
    mocks.sendMutation.mockRejectedValueOnce(new WorkshopMutationError('private detail', 503, 'SERVICE_UNAVAILABLE', false, failureId));
    renderAction();
    const textarea = openAndFill();
    submit();
    await screen.findByText(tShell('mutationfailure.serviceUnavailable'));
    expect(textarea).not.toHaveAttribute('aria-invalid');

    fireEvent.click(screen.getByText(DIAGNOSTICS));

    const report = screen.getByText(new RegExp(`Diagnostic ID: ${failureId}`, 'u'));
    // The server did not say whether it wrote anything before it failed.
    expect(report).toHaveTextContent('Outcome: unknown');
    expect(report).toHaveTextContent('HTTP status: 503');
    expect(screen.getByRole('button', { name: diagnosticsMessages.en.copyDiagnostics })).toBeVisible();
  });

  it('marks a rejected reason as invalid input', async () => {
    mocks.sendMutation.mockRejectedValueOnce(new WorkshopMutationError('invalid', 422, 'INVALID_REQUEST'));
    renderAction();
    const textarea = openAndFill();

    submit();

    await screen.findByText(tShell('mutationfailure.invalidContent'));
    expect(textarea).toHaveAttribute('aria-invalid', 'true');
  });
});

describe('PackageModerationAction dialog', () => {
  it('describes the dialog and the reason field', () => {
    renderAction();
    const textarea = openAndFill();

    expect(screen.getByRole('dialog')).toHaveAccessibleDescription(
      expect.stringContaining(t('packagemoderationaction.thisActionChangesOnlyWhetherThePackageIsPublic')),
    );
    expect(textarea).toHaveAccessibleDescription(
      expect.stringContaining(t('packagemoderationaction.submissionChecksTheContentStateShownOnThisPage')),
    );
    expect(textarea).not.toHaveAttribute('aria-invalid');
  });

  it('suppresses a second submit while the first is in flight', async () => {
    let settle!: (value: ReturnType<typeof packageOutcome>) => void;
    mocks.sendMutation.mockImplementationOnce(() => new Promise((resolve) => {
      settle = resolve;
    }));
    renderAction();
    openAndFill();
    const submitButton = confirmUnlisting();

    fireEvent.click(submitButton);
    // A second submission of the form itself, as a keyboard submit would send it.
    fireEvent.submit(submitButton.form!);

    expect(mocks.sendMutation).toHaveBeenCalledTimes(1);
    expect(submitButton).toBeDisabled();
    settle(packageOutcome());
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it.each([
    [' ', 1, false],
    ['Policy violation', 16, true],
  ])('enables confirming only once the reason %j has text, counting its characters', (reason, count, enabled) => {
    renderAction();
    openAndFill(reason);

    expect(confirmUnlisting()).toHaveProperty('disabled', !enabled);
    expect(screen.getByText(tShared('moderationreasondialog.count', { count, max: 1000 }))).toBeVisible();
  });

  it('names the work and what unlisting does in its target card', () => {
    renderAction();
    openAndFill();

    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText(t('moderationtarget.workContext', {
      owner: t('moderationtarget.official'),
      type: tShared('packagegovernance.dlc'),
      version: '1.2.0',
      versions: t('moderationtarget.versionCount', { count: 3 }),
    }))).toBeVisible();
    expect(within(dialog).getByTitle(packageId)).toBeVisible();
    expect(within(dialog).getByRole('button', { name: t('packagegovernance.copyPackageId') })).toBeVisible();
  });

  it('lists what unlisting does, keeping every version', () => {
    renderAction();
    openAndFill();

    const effects = within(screen.getByRole('dialog')).getByRole('list', { name: tShared('moderationreasondialog.effects') });
    expect(within(effects).getAllByRole('listitem')).toHaveLength(3);
    expect(within(effects).getByText(t('packagemoderationaction.effectVersionsKept', { count: 3 }))).toBeInTheDocument();
  });
});
