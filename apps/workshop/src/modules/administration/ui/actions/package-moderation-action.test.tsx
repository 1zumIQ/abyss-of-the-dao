/** @vitest-environment jsdom */

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { workshopPackageModerationHttpResponseCodec } from '@/modules/moderation/domain';

import { PackageModerationAction } from './package-moderation-action';

const mocks = vi.hoisted(() => {
  class MutationError extends Error {
    constructor(
      message: string,
      readonly status: number | null = null,
      readonly code: string | null = null,
      readonly outcomeUnknown = false,
    ) {
      super(message);
      this.name = 'WorkshopMutationError';
    }
  }

  return {
    MutationError,
    refresh: vi.fn(),
    sendMutation: vi.fn(),
    uuidV7: vi.fn(),
  };
});

vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: mocks.refresh }),
}));

vi.mock('uuid', () => ({ v7: mocks.uuidV7 }));

vi.mock('@/modules/shell/ui', () => ({
  sendWorkshopMutation: mocks.sendMutation,
  WorkshopMutationError: mocks.MutationError,
}));

const packageRecordId = '019b1022-8a8e-7a86-96e8-3d458ac39501';
const packageId = 'dlc:daoyuan.snow';
const mutationIds = [
  '019b1022-8a8e-7a86-96e8-3d458ac39502',
  '019b1022-8a8e-7a86-96e8-3d458ac39503',
  '019b1022-8a8e-7a86-96e8-3d458ac39504',
] as const;

function renderAction() {
  return render(
    <PackageModerationAction
      availability="available"
      availabilityRevision={8}
      availabilityUpdatedAt="2026-07-19T00:00:00.000Z"
      packageId={packageId}
      packageRecordId={packageRecordId}
    />,
  );
}

function openAndFill(reason = 'Policy violation') {
  fireEvent.click(screen.getByRole('button', { name: `下架 ${packageId}` }));
  const textarea = screen.getByRole('textbox', { name: '下架原因' });
  fireEvent.change(textarea, { target: { value: reason } });
  return textarea;
}

function submit() {
  fireEvent.click(screen.getByRole('button', { name: `确认下架 ${packageId}` }));
}

beforeEach(() => {
  mocks.uuidV7.mockReset();
  mutationIds.forEach((mutationId) => mocks.uuidV7.mockReturnValueOnce(mutationId));
  mocks.sendMutation.mockReset();
  mocks.refresh.mockReset();
});

describe('PackageModerationAction', () => {
  it('reuses the V2 mutation ID only while an exact retry outcome is unknown', async () => {
    mocks.sendMutation
      .mockRejectedValueOnce(new mocks.MutationError(
        '网络连接失败，操作结果尚未确认，请使用相同内容重试',
        null,
        null,
        true,
      ))
      .mockRejectedValueOnce(new mocks.MutationError(
        '服务器返回的状态不完整，请重新读取状态',
        200,
        null,
        true,
      ))
      .mockResolvedValueOnce({});
    renderAction();
    const textarea = openAndFill();

    submit();
    await screen.findByText('网络连接失败，操作结果尚未确认，请使用相同内容重试');
    submit();
    await screen.findByText('服务器返回的状态不完整，请重新读取状态');

    const firstBody = mocks.sendMutation.mock.calls[0]?.[0].body;
    const secondBody = mocks.sendMutation.mock.calls[1]?.[0].body;
    expect(firstBody).toMatchObject({
      schemaVersion: 2,
      data: {
        mutationId: mutationIds[0],
        expectedAvailability: 'available',
        expectedAvailabilityRevision: 8,
        expectedAvailabilityUpdatedAt: '2026-07-19T00:00:00.000Z',
      },
    });
    expect(secondBody).toEqual(firstBody);
    expect(mocks.uuidV7).toHaveBeenCalledTimes(1);

    fireEvent.change(textarea, { target: { value: 'Different reason' } });
    submit();
    await screen.findByText('状态已登记，公开目录待同步。');
    expect(mocks.sendMutation.mock.calls[2]?.[0].body).toMatchObject({
      data: { mutationId: mutationIds[1], reason: 'Different reason' },
    });
    expect(mocks.uuidV7).toHaveBeenCalledTimes(2);
  });

  it('clears the identity after a 409 and requires explicit reconfirmation', async () => {
    mocks.sendMutation
      .mockRejectedValueOnce(new mocks.MutationError(
        'conflict',
        409,
        'PACKAGE_STATE_CONFLICT',
      ))
      .mockResolvedValueOnce({});
    renderAction();
    openAndFill();

    submit();
    await screen.findByText('页面状态已变化，请刷新后重新确认。');
    expect(mocks.refresh).toHaveBeenCalledTimes(1);

    submit();
    await screen.findByText('状态已登记，公开目录待同步。');
    expect(mocks.sendMutation.mock.calls[0]?.[0].body.data.mutationId)
      .toBe(mutationIds[0]);
    expect(mocks.sendMutation.mock.calls[1]?.[0].body.data.mutationId)
      .toBe(mutationIds[1]);
  });

  it('closes on success, refreshes, and announces that Registry synchronization is pending', async () => {
    mocks.sendMutation.mockResolvedValueOnce({});
    renderAction();
    openAndFill('  Cafe\u0301\r\nreview  ');

    submit();

    expect(await screen.findByText('状态已登记，公开目录待同步。')).toHaveAttribute(
      'aria-live',
      'polite',
    );
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(mocks.refresh).toHaveBeenCalledTimes(1);
    expect(mocks.sendMutation).toHaveBeenCalledWith(expect.objectContaining({
      body: expect.objectContaining({
        data: expect.objectContaining({ reason: 'Café\nreview' }),
      }),
      responseSchema: workshopPackageModerationHttpResponseCodec.decodedSchema,
    }));
  });

  it('associates its description and error with the textarea and suppresses duplicate submits', async () => {
    let settle!: () => void;
    mocks.sendMutation.mockImplementationOnce(() => new Promise<void>((resolve) => {
      settle = resolve;
    }));
    renderAction();
    const textarea = openAndFill();
    const submitButton = screen.getByRole('button', { name: `确认下架 ${packageId}` });
    const descriptionId = textarea.getAttribute('aria-describedby');

    expect(descriptionId).toBeTruthy();
    expect(document.getElementById(descriptionId ?? '')).toHaveTextContent(
      '提交时会核对页面读取时的内容状态',
    );
    expect(textarea).not.toHaveAttribute('aria-invalid');

    fireEvent.click(submitButton);
    fireEvent.submit(submitButton.closest('form') as HTMLFormElement);
    expect(mocks.sendMutation).toHaveBeenCalledTimes(1);
    expect(submitButton).toBeDisabled();

    settle();
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('exposes a mutation-ID conflict as a linked field error', async () => {
    mocks.sendMutation.mockRejectedValueOnce(new mocks.MutationError(
      'conflict',
      409,
      'MUTATION_ID_CONFLICT',
    ));
    renderAction();
    const textarea = openAndFill();

    submit();
    const error = await screen.findByText(
      '请求标识已被其他操作使用，请重新确认后再次提交。',
    );
    expect(textarea).toHaveAttribute('aria-invalid', 'true');
    expect(textarea.getAttribute('aria-describedby')?.split(' ')).toContain(error.id);
  });
});
