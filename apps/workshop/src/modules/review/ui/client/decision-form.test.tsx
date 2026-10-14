/** @vitest-environment jsdom */

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { WorkshopMutationError } from '@/modules/shell/ui/client-http';
import { ReviewDecisionForm } from './decision-form';

const mocks = vi.hoisted(() => {
  return {
    mutate: vi.fn(),
    sendMutation: vi.fn(),
  };
});

vi.mock('swr', () => ({
  useSWRConfig: () => ({ mutate: mocks.mutate }),
}));
vi.mock('@/modules/shell/ui/client-http', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/modules/shell/ui/client-http')>(),
  sendWorkshopMutation: mocks.sendMutation,
}));

const submissionId = '01890d57-02d8-7cc1-98a1-123456789a01';
const mutationToken = `review_cas_v1_${'a'.repeat(43)}`;
const targetLabel = `Snow v1.2.3（mod:pub.snow；提交 ${submissionId}）`;
const locatorOptions = Object.freeze({
  entries: [],
  assets: [],
  styles: [],
  relations: { dependency: [], conflict: [] },
});

beforeEach(() => {
  mocks.mutate.mockReset();
  mocks.sendMutation.mockReset();
});

describe('ReviewDecisionForm command outcome', () => {
  it('distinguishes current approval failure from historical dependency evidence and retains the note', async () => {
    mocks.sendMutation.mockRejectedValueOnce(new WorkshopMutationError(
      'private catalog hash detail', 422, 'REVIEW_DEPENDENCY_INVALID', false,
      '01890d57-02d8-7cc1-98a1-123456789aff',
    ));
    render(<ReviewDecisionForm locatorOptions={locatorOptions} mutationToken={mutationToken}
      submissionId={submissionId} targetLabel={targetLabel} />);
    fireEvent.change(screen.getByRole('textbox', { name: "Review notes (optional)" }), {
      target: { value: '保留这段审核备注' },
    });
    fireEvent.click(screen.getByRole('button', { name: "Approve and publish" }));
    fireEvent.click(screen.getByRole('button', { name: "Confirm approval and publication" }));

    const message = await screen.findByText(/Current publication checks failed/u);
    expect(message).toHaveTextContent(/approval did not complete/u);
    expect(message).toHaveTextContent(/dependencies reflect submission time/u);
    expect(message).toHaveTextContent(/Copy diagnostics when reporting/u);
    expect(message).toHaveTextContent(/If dependencies need changes.*reject.*author to revise/u);
    expect(message).not.toHaveTextContent(/Reload|refresh/iu);
    expect(screen.getByRole('textbox', { name: "Review notes (optional)" })).toHaveValue('保留这段审核备注');
    expect(screen.getByRole('button', { name: "Approve and publish" })).toBeEnabled();
    expect(screen.getByRole('button', { name: "Confirm rejection" })).toBeEnabled();
    expect(screen.getByText(/01890d57-02d8-7cc1-98a1-123456789aff/u)).toBeInTheDocument();
    expect(screen.queryByText('private catalog hash detail')).not.toBeInTheDocument();
    expect(mocks.mutate).not.toHaveBeenCalled();
  });

  it('preserves rejected feedback and lets the reviewer remove an invalid locator before retrying', async () => {
    mocks.sendMutation.mockRejectedValueOnce(new WorkshopMutationError(
      'private locator detail', 422, 'REVIEW_FEEDBACK_LOCATOR_INVALID', false,
      '01890d57-02d8-7cc1-98a1-123456789aff',
    )).mockResolvedValueOnce({ schemaVersion: 1, data: {} });
    mocks.mutate.mockResolvedValue(undefined);
    render(<ReviewDecisionForm locatorOptions={locatorOptions} mutationToken={mutationToken}
      submissionId={submissionId} targetLabel={targetLabel} />);
    fireEvent.change(screen.getByRole('textbox', { name: "Overall rejection reason" }), {
      target: { value: '请补充作品简介' },
    });
    fireEvent.click(screen.getByRole('button', { name: "Add location issue" }));
    fireEvent.change(screen.getByRole('textbox', { name: "Issue description" }), {
      target: { value: '这个字段需要补充' },
    });
    fireEvent.click(screen.getByText("Precise location (optional)"));
    fireEvent.change(screen.getByRole('textbox', { name: "Field path" }), {
      target: { value: '/missing_field' },
    });
    fireEvent.click(screen.getByRole('button', { name: "Confirm rejection" }));
    fireEvent.click(screen.getByRole('button', { name: "Confirm rejection" }));

    const message = await screen.findByText(/feedback target or location is invalid/u);
    expect(message).toHaveTextContent(/not saved.*Select a target/u);
    expect(message).toHaveTextContent(/remove.*overall rejection reason/u);
    expect(screen.getByRole('textbox', { name: "Overall rejection reason" })).toHaveValue('请补充作品简介');
    expect(screen.getByRole('textbox', { name: "Issue description" })).toHaveValue('这个字段需要补充');
    expect(screen.getByRole('textbox', { name: "Field path" })).toHaveValue('/missing_field');
    expect(screen.getByText(/01890d57-02d8-7cc1-98a1-123456789aff/u)).toBeInTheDocument();
    expect(screen.queryByText('private locator detail')).not.toBeInTheDocument();
    expect(mocks.mutate).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Remove location issue 1' }));
    fireEvent.click(screen.getByRole('button', { name: "Confirm rejection" }));
    fireEvent.click(screen.getByRole('button', { name: "Confirm rejection" }));
    expect(await screen.findByRole('button', { name: "Rejection decision saved" })).toBeDisabled();
    expect(mocks.sendMutation.mock.calls[1]?.[0].body).toMatchObject({
      data: { action: 'reject', reason: '请补充作品简介', feedback: [] },
    });
  });

  it('explains that a fresh approval is blocked by the current MOD owner state', async () => {
    mocks.sendMutation.mockRejectedValueOnce(new WorkshopMutationError(
      'private server detail',
      409,
      'REVIEW_OWNER_INELIGIBLE',
    ));
    render(
      <ReviewDecisionForm
        locatorOptions={locatorOptions}
        mutationToken={mutationToken}
        submissionId={submissionId}
        targetLabel={targetLabel}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: "Approve and publish" }));
    fireEvent.click(screen.getByRole('button', { name: "Confirm approval and publication" }));

    expect(await screen.findByText(
      "The MOD author is not eligible to publish, so this submission cannot be approved. It can still be rejected.",
    )).toBeInTheDocument();
  });

  it('keeps a committed decision successful and only retries its failed refresh', async () => {
    mocks.sendMutation.mockResolvedValueOnce({ schemaVersion: 1, data: {} });
    mocks.mutate
      .mockRejectedValueOnce(new Error('GET unavailable'))
      .mockResolvedValueOnce(undefined);
    render(
      <ReviewDecisionForm
        locatorOptions={locatorOptions}
        mutationToken={mutationToken}
        submissionId={submissionId}
        targetLabel={targetLabel}
      />,
    );

    fireEvent.change(screen.getByRole('textbox', { name: "Review notes (optional)" }), {
      target: { value: 'Looks good' },
    });
    fireEvent.click(screen.getByRole('button', {
      name: "Approve and publish",
    }));
    expect(mocks.sendMutation).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', {
      name: "Confirm approval and publication",
    }));

    expect(await screen.findByText(
      /Approval saved.*latest state could not be loaded/u,
    )).toBeInTheDocument();
    const committedButton = screen.getByRole('button', {
      name: "Approval decision saved",
    });
    expect(committedButton).toBeDisabled();
    fireEvent.click(committedButton);
    expect(mocks.sendMutation).toHaveBeenCalledTimes(1);
    expect(mocks.sendMutation.mock.calls[0]?.[0].body).toMatchObject({
      schemaVersion: 1,
      data: { action: 'approve', note: 'Looks good' },
    });

    fireEvent.click(screen.getByRole('button', {
      name: "Reload saved decision",
    }));
    await waitFor(() => {
      expect(screen.getByText("Review decision saved; latest state reloaded."))
        .toBeInTheDocument();
    });

    expect(mocks.sendMutation).toHaveBeenCalledTimes(1);
    expect(mocks.mutate).toHaveBeenCalledTimes(2);
  });

  it('aborts approval without a mutation and restores focus to its trigger', async () => {
    render(
      <ReviewDecisionForm
        locatorOptions={locatorOptions}
        mutationToken={mutationToken}
        submissionId={submissionId}
        targetLabel={targetLabel}
      />,
    );
    const trigger = screen.getByRole('button', {
      name: "Approve and publish",
    });
    trigger.focus();
    fireEvent.click(trigger);

    const dialog = screen.getByRole('dialog', { name: "Approve and start publication?" });
    expect(dialog).toHaveAccessibleDescription(
      new RegExp(`Target: ${targetLabel}`, 'u'),
    );
    expect(dialog).toHaveAccessibleDescription(
      /Irreversible: After approval, this submission cannot be rejected/u,
    );
    fireEvent.click(screen.getByRole('button', { name: "Cancel" }));

    await waitFor(() => expect(trigger).toHaveFocus());
    expect(mocks.sendMutation).not.toHaveBeenCalled();
  });

  it('closes a prepared decision when its projection becomes stale', async () => {
    const view = render(
      <ReviewDecisionForm
        locatorOptions={locatorOptions}
        mutationToken={mutationToken}
        submissionId={submissionId}
        targetLabel={targetLabel}
      />,
    );
    fireEvent.click(screen.getByRole('button', {
      name: "Approve and publish",
    }));
    expect(screen.getByRole('dialog', { name: "Approve and start publication?" }))
      .toBeInTheDocument();

    view.rerender(
      <ReviewDecisionForm
        disabled
        locatorOptions={locatorOptions}
        mutationToken={mutationToken}
        submissionId={submissionId}
        targetLabel={targetLabel}
      />,
    );

    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: "Approve and start publication?" }))
        .not.toBeInTheDocument();
    });
    expect(screen.getByRole('button', {
      name: "Approve and publish",
    })).toBeDisabled();
    view.rerender(
      <ReviewDecisionForm
        locatorOptions={locatorOptions}
        mutationToken={mutationToken}
        submissionId={submissionId}
        targetLabel={targetLabel}
      />,
    );
    expect(screen.queryByRole('dialog', { name: "Approve and start publication?" }))
      .not.toBeInTheDocument();
    expect(mocks.sendMutation).not.toHaveBeenCalled();
  });

  it('requires a second targeted confirmation before rejecting', async () => {
    mocks.sendMutation.mockResolvedValueOnce({ schemaVersion: 1, data: {} });
    mocks.mutate.mockResolvedValue(undefined);
    render(
      <ReviewDecisionForm
        locatorOptions={locatorOptions}
        mutationToken={mutationToken}
        submissionId={submissionId}
        targetLabel={targetLabel}
      />,
    );
    fireEvent.change(screen.getByRole('textbox', { name: "Overall rejection reason" }), {
      target: { value: 'The dependency evidence must be corrected.' },
    });
    fireEvent.click(screen.getByRole('button', { name: "Confirm rejection" }));

    const dialog = screen.getByRole('dialog', { name: "Reject and request revisions?" });
    expect(dialog).toHaveAccessibleDescription(
      /Consequence: The rejection reason and precise feedback are saved permanently/u,
    );
    expect(mocks.sendMutation).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: "Confirm rejection" }));

    await waitFor(() => expect(mocks.sendMutation).toHaveBeenCalledTimes(1));
    expect(mocks.sendMutation.mock.calls[0]?.[0].body).toMatchObject({
      schemaVersion: 1,
      data: {
        action: 'reject',
        reason: 'The dependency evidence must be corrected.',
      },
    });
  });

  it('hands focus to adjacent feedback and then back to the add control', async () => {
    render(
      <ReviewDecisionForm
        locatorOptions={locatorOptions}
        mutationToken={mutationToken}
        submissionId={submissionId}
        targetLabel={targetLabel}
      />,
    );
    const add = screen.getByRole('button', { name: "Add location issue" });
    fireEvent.click(add);
    fireEvent.click(add);

    const firstRemove = screen.getByRole('button', {
      name: 'Remove location issue 1',
    });
    firstRemove.focus();
    fireEvent.click(firstRemove);

    await waitFor(() => {
      expect(screen.getByRole('button', {
        name: 'Remove location issue 1',
      })).toHaveFocus();
    });
    fireEvent.click(screen.getByRole('button', {
      name: 'Remove location issue 1',
    }));
    await waitFor(() => expect(add).toHaveFocus());
  });
});
