/** @vitest-environment jsdom */

import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { WorkshopMutationError } from '@daoyuan/workshop-client/shell/client-http';

import { PackageModerationAction } from './package-moderation-action';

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

function renderAction() {
  return render(
    <PackageModerationAction
      availability="available"
      availabilityRevision={8}
      availabilityUpdatedAt="2026-07-19T00:00:00.000Z"
      onReadModelChanged={mocks.readModelChanged}
      packageId={packageId}
      packageRecordId={packageRecordId}
      work={work}
    />,
  );
}

function openAndFill(reason = 'Policy violation') {
  fireEvent.click(screen.getByRole('button', { name: `Unlist ${work.title}` }));
  const textarea = screen.getByRole('textbox', { name: "Unlisting reason" });
  fireEvent.change(textarea, { target: { value: reason } });
  return textarea;
}

function submit() {
  fireEvent.click(screen.getByRole('button', { name: `Confirm unlisting ${work.title}` }));
}

beforeEach(() => {
  mocks.uuidV7.mockReset();
  mutationIds.forEach((mutationId) => mocks.uuidV7.mockReturnValueOnce(mutationId));
  mocks.sendMutation.mockReset();
  mocks.readModelChanged.mockReset();
});

describe('PackageModerationAction', () => {
  it('closes a portal dialog and disables its trigger when data becomes stale', () => {
    const view = renderAction();
    openAndFill();
    expect(screen.getByRole('dialog')).toHaveAccessibleName(`Unlist ${work.title}?`);
    expect(screen.getByRole('heading', { name: `Unlist ${work.title}?` })).toBeVisible();
    expect(screen.getByRole('dialog')).toBeInTheDocument();

    view.rerender(
      <PackageModerationAction
        availability="available"
        availabilityRevision={8}
        availabilityUpdatedAt="2026-07-19T00:00:00.000Z"
        disabled
        onReadModelChanged={mocks.readModelChanged}
        packageId={packageId}
        packageRecordId={packageRecordId}
        work={work}
      />,
    );

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: `Unlist ${work.title}` })).toBeDisabled();
    view.rerender(
      <PackageModerationAction
        availability="available"
        availabilityRevision={8}
        availabilityUpdatedAt="2026-07-19T00:00:00.000Z"
        onReadModelChanged={mocks.readModelChanged}
        packageId={packageId}
        packageRecordId={packageRecordId}
        work={work}
      />,
    );
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: `Unlist ${work.title}` })).toBeEnabled();
  });

  it('reuses the v1 mutation ID only while an exact retry outcome is unknown', async () => {
    mocks.sendMutation
      .mockRejectedValueOnce(new WorkshopMutationError(
        "The network connection failed and the outcome is unconfirmed. Retry with the same content.",
        null,
        null,
        true,
      ))
      .mockRejectedValueOnce(new WorkshopMutationError(
        "The server returned incomplete state. Reload the state.",
        200,
        null,
        true,
        null,
        undefined,
        'result',
      ))
      .mockResolvedValueOnce(packageOutcome({ mutationId: mutationIds[1] }));
    renderAction();
    const textarea = openAndFill();

    submit();
    await screen.findByText("The network connection failed and the outcome is unconfirmed. Retry with the same content.");
    submit();
    await screen.findByText("The server returned incomplete state. Reload the state.");

    const firstBody = mocks.sendMutation.mock.calls[0]?.[0].body;
    const secondBody = mocks.sendMutation.mock.calls[1]?.[0].body;
    expect(firstBody).toMatchObject({
      schemaVersion: 1,
      data: {
        mutationId: mutationIds[0],
        expectedAvailability: 'available',
        expectedAvailabilityRevision: 8,
        expectedAvailabilityUpdatedAt: '2026-07-19T00:00:00.000Z',
      },
    });
    expect(secondBody).toEqual(firstBody);

    fireEvent.change(textarea, { target: { value: 'Different reason' } });
    submit();
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(mocks.sendMutation.mock.calls[2]?.[0].body).toMatchObject({
      data: { mutationId: mutationIds[1], reason: 'Different reason' },
    });
  });

  it('closes after a 409 and requires explicit confirmation of refreshed state', async () => {
    mocks.sendMutation
      .mockRejectedValueOnce(new WorkshopMutationError(
        'conflict',
        409,
        'PACKAGE_STATE_CONFLICT',
      ))
      .mockResolvedValueOnce(packageOutcome({
        availability: 'available',
        availabilityRevision: 10,
        availabilityUpdatedAt: '2026-07-19T02:00:00.000Z',
        mutationId: mutationIds[1],
      }));
    const view = renderAction();
    openAndFill();

    submit();
    await screen.findByText("The package state changed. Load the latest state and confirm again.");
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(mocks.sendMutation).toHaveBeenCalledTimes(1);
    expect(mocks.readModelChanged).toHaveBeenCalledTimes(1);

    view.rerender(
      <PackageModerationAction
        availability="withdrawn"
        availabilityRevision={9}
        availabilityUpdatedAt="2026-07-19T01:00:00.000Z"
        onReadModelChanged={mocks.readModelChanged}
        packageId={packageId}
        packageRecordId={packageRecordId}
        work={work}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: `Restore ${work.title}` }));
    fireEvent.change(screen.getByRole('textbox', { name: "Restoration reason" }), {
      target: { value: 'Appeal accepted' },
    });
    fireEvent.click(screen.getByRole('button', { name: `Confirm restoration ${work.title}` }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(mocks.sendMutation.mock.calls[0]?.[0].body.data.mutationId)
      .toBe(mutationIds[0]);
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

  it('closes on success, invalidates its read model, and announces pending synchronization', async () => {
    mocks.sendMutation.mockResolvedValueOnce(packageOutcome());
    renderAction();
    openAndFill('  Cafe\u0301\r\nreview  ');

    submit();

    expect(await screen.findByText("Status saved. The public directory will update shortly.")).toHaveAttribute(
      'aria-live',
      'polite',
    );
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(mocks.readModelChanged).toHaveBeenCalledTimes(1);
    expect(mocks.sendMutation).toHaveBeenCalledWith(expect.objectContaining({
      body: expect.objectContaining({
        data: expect.objectContaining({ reason: 'Café\nreview' }),
      }),
    }));
  });

  it('keeps a committed result when the projection refresh fails', async () => {
    mocks.sendMutation.mockResolvedValueOnce(packageOutcome());
    mocks.readModelChanged.mockRejectedValueOnce(new Error('refresh unavailable'));
    renderAction();
    openAndFill();

    submit();

    expect(await screen.findByText(
      "Status saved. Refresh to check the latest result.",
    )).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.queryByText("Content status could not be changed. Check the reason and retry."))
      .not.toBeInTheDocument();
  });

  it('associates its description and error with the textarea and suppresses duplicate submits', async () => {
    let settle!: (value: ReturnType<typeof packageOutcome>) => void;
    mocks.sendMutation.mockImplementationOnce(() => new Promise((resolve) => {
      settle = resolve;
    }));
    renderAction();
    const textarea = openAndFill();
    const submitButton = screen.getByRole('button', { name: `Confirm unlisting ${work.title}` });

    expect(screen.getByRole('dialog')).toHaveAccessibleDescription(
      /Versions and files are kept/u,
    );
    expect(textarea).toHaveAccessibleDescription(/reason will be saved/u);
    expect(textarea).not.toHaveAttribute('aria-invalid');

    fireEvent.click(submitButton);
    fireEvent.submit(submitButton.closest('form') as HTMLFormElement);
    expect(mocks.sendMutation).toHaveBeenCalledTimes(1);
    expect(submitButton).toBeDisabled();

    settle(packageOutcome());
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('keeps a server failure ID copyable without marking the reason invalid', async () => {
    const failureId = '0b6f1f8e-3c55-4c8f-9d3e-2f6a1b7c9d10';
    mocks.sendMutation.mockRejectedValueOnce(new WorkshopMutationError('private detail', 503, 'SERVICE_UNAVAILABLE', false, failureId));
    renderAction();
    const textarea = openAndFill();

    submit();
    await screen.findByText('The service is temporarily unavailable. Try again later.');
    expect(textarea).not.toHaveAttribute('aria-invalid');
    fireEvent.click(screen.getByText('Diagnostics'));
    const report = screen.getByText(new RegExp(`Diagnostic ID: ${failureId}`, 'u'));
    expect(report).toHaveTextContent('Outcome：rejected');
    expect(report).toHaveTextContent('HTTP status: 503');
    expect(screen.getByRole('button', { name: 'Copy diagnostics' })).toBeVisible();
  });

  it('marks a rejected reason as invalid input', async () => {
    mocks.sendMutation.mockRejectedValueOnce(new WorkshopMutationError('invalid', 422, 'INVALID_REQUEST'));
    renderAction();
    const textarea = openAndFill();
    submit();
    await screen.findByText('The submitted content does not meet the current requirements. Check it and retry.');
    expect(textarea).toHaveAttribute('aria-invalid', 'true');
  });

  it('keeps confirming disabled until the reason has text', () => {
    renderAction();
    const textarea = openAndFill(' ');
    const confirm = screen.getByRole('button', { name: `Confirm unlisting ${work.title}` });
    expect(confirm).toBeDisabled();
    expect(screen.getByText('1 / 1000')).toBeVisible();

    fireEvent.change(textarea, { target: { value: 'Policy violation' } });
    expect(confirm).toBeEnabled();
    expect(screen.getByText('16 / 1000')).toBeVisible();
    expect(mocks.sendMutation).not.toHaveBeenCalled();
  });

  it('names the work and what unlisting does in its target card', () => {
    renderAction();
    openAndFill();
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('Official · DLC · v1.2.0 · 3 versions')).toBeVisible();
    expect(within(dialog).getByTitle(packageId)).toBeVisible();
    expect(within(dialog).getByRole('button', { name: 'Copy package ID' })).toBeVisible();
    const effects = within(dialog).getByRole('list', { name: 'What this does' });
    expect(within(effects).getAllByRole('listitem')).toHaveLength(3);
    expect(effects).toHaveTextContent(/All 3 versions and their files are kept/u);
  });

  it('keeps the failure details of a state conflict while reloading', async () => {
    const failureId = '0b6f1f8e-3c55-4c8f-9d3e-2f6a1b7c9d10';
    mocks.sendMutation.mockRejectedValueOnce(new WorkshopMutationError('conflict', 409, 'PACKAGE_STATE_CONFLICT', false, failureId));
    renderAction();
    openAndFill();
    submit();
    await screen.findByText("The package state changed. Load the latest state and confirm again.");
    fireEvent.click(screen.getByText('Diagnostics'));
    expect(screen.getByText(new RegExp(`Diagnostic ID: ${failureId}`, 'u'))).toHaveTextContent('Error code：PACKAGE_STATE_CONFLICT');
  });

  it('closes and announces a mutation-ID conflict for explicit reconfirmation', async () => {
    mocks.sendMutation.mockRejectedValueOnce(new WorkshopMutationError(
      'conflict',
      409,
      'MUTATION_ID_CONFLICT',
    ));
    renderAction();
    openAndFill();

    submit();
    const error = await screen.findByText(
      "This action could not be confirmed. Review it and submit again.",
    );
    expect(error).toHaveAttribute('aria-live', 'polite');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(mocks.readModelChanged).toHaveBeenCalledTimes(1);
  });

  it('keeps its mutation ID when a valid success belongs to another target', async () => {
    mocks.sendMutation
      .mockResolvedValueOnce(packageOutcome({ packageRecordId: mutationIds[1] }))
      .mockResolvedValueOnce(packageOutcome());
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
