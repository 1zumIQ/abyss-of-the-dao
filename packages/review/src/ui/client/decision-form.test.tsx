/** @vitest-environment jsdom */

import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { WorkshopMutationError } from '@daoyuan/workshop-client/shell/client-http';
import { setClientLocale } from '@daoyuan/i18n/browser';
import { LocaleProvider } from '@daoyuan/i18n/react';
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
vi.mock('@daoyuan/workshop-client/shell/client-http', async (importOriginal) => ({
  ...await importOriginal<typeof import('@daoyuan/workshop-client/shell/client-http')>(),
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

function selectRejection() {
  fireEvent.click(screen.getByRole('tab', { name: 'Reject and request revisions' }));
}

describe('ReviewDecisionForm command outcome', () => {
  it('localizes preparation failures by code and updates them when the locale changes', () => {
    const { unmount } = render(
      <LocaleProvider initialLocale="en">
        <ReviewDecisionForm locatorOptions={locatorOptions} mutationToken={mutationToken}
          submissionId={submissionId} targetLabel={targetLabel} />
      </LocaleProvider>,
    );
    selectRejection();
    fireEvent.change(screen.getByRole('textbox', { name: 'Overall rejection reason' }), {
      target: { value: '请补充摘要' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Add location issue' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Issue description' }), {
      target: { value: '请明确文本位置' },
    });
    fireEvent.change(screen.getByRole('combobox', { name: 'Area' }), { target: { value: 'readme' } });
    fireEvent.click(screen.getByText('Precise location (optional)'));
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Start line' }), { target: { value: '3' } });
    fireEvent.click(screen.getByRole('button', { name: 'Confirm rejection' }));

    expect(screen.getByText(/Complete all four text positions/u)).toBeInTheDocument();
    expect(screen.queryByText('Text positions must be complete positive integers')).not.toBeInTheDocument();
    act(() => { setClientLocale('zh'); });
    expect(screen.getByText(/请用正整数填写全部四个文本位置字段/u)).toBeInTheDocument();
    expect(screen.queryByText(/Complete all four text positions/u)).not.toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: '整版驳回原因' })).toHaveValue('请补充摘要');
    expect(mocks.sendMutation).not.toHaveBeenCalled();
    unmount();
    setClientLocale('en');
  });

  it('uses segmented tabs with roving focus and preserves both decision drafts', () => {
    render(<ReviewDecisionForm locatorOptions={locatorOptions} mutationToken={mutationToken}
      submissionId={submissionId} targetLabel={targetLabel} />);
    const approveTab = screen.getByRole('tab', { name: 'Approve and publish' });
    const rejectTab = screen.getByRole('tab', { name: 'Reject and request revisions' });
    expect(approveTab).toHaveAttribute('aria-selected', 'true');
    expect(rejectTab).toHaveAttribute('tabindex', '-1');
    expect(screen.getByRole('tabpanel')).toHaveAccessibleName('Approve and publish');
    expect(screen.queryByRole('tabpanel', { name: 'Reject and request revisions' }))
      .not.toBeInTheDocument();

    fireEvent.change(screen.getByRole('textbox', { name: 'Review notes (optional)' }), {
      target: { value: '保留批准备注' },
    });
    approveTab.focus();
    fireEvent.keyDown(approveTab, { key: 'ArrowRight' });
    expect(rejectTab).toHaveFocus();
    expect(rejectTab).toHaveAttribute('aria-selected', 'true');
    expect(approveTab).toHaveAttribute('tabindex', '-1');
    expect(screen.getByRole('tabpanel')).toHaveAccessibleName('Reject and request revisions');
    expect(screen.queryByRole('textbox', { name: 'Review notes (optional)' }))
      .not.toBeInTheDocument();

    fireEvent.change(screen.getByRole('textbox', { name: 'Overall rejection reason' }), {
      target: { value: '保留驳回原因' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Add location issue' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Issue description' }), {
      target: { value: '保留定位反馈' },
    });
    fireEvent.keyDown(rejectTab, { key: 'Home' });
    expect(approveTab).toHaveFocus();
    expect(screen.getByRole('textbox', { name: 'Review notes (optional)' }))
      .toHaveValue('保留批准备注');

    fireEvent.keyDown(approveTab, { key: 'End' });
    expect(rejectTab).toHaveFocus();
    expect(screen.getByRole('textbox', { name: 'Overall rejection reason' }))
      .toHaveValue('保留驳回原因');
    expect(screen.getByRole('textbox', { name: 'Issue description' }))
      .toHaveValue('保留定位反馈');
    expect(screen.getByRole('tabpanel')).toHaveAccessibleName('Reject and request revisions');
  });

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

    const message = await screen.findByText(/Approval failed the latest checks/u);
    expect(message).toHaveTextContent(/report shows results from submission time/u);
    expect(message).toHaveTextContent(/If dependencies need changes.*reject.*author to revise/u);
    expect(message).not.toHaveTextContent(/Reload|refresh/iu);
    expect(screen.getByRole('textbox', { name: "Review notes (optional)" })).toHaveValue('保留这段审核备注');
    expect(screen.getByRole('button', { name: "Approve and publish" })).toBeEnabled();
    selectRejection();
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
    selectRejection();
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

    const message = await screen.findByText(/decision was not saved/u);
    expect(message).toHaveTextContent(/Check the feedback location/u);
    expect(message).toHaveTextContent(/overall rejection reason/u);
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

    expect(await screen.findByText(/author is not eligible.*cannot be approved/u))
      .toBeInTheDocument();
    selectRejection();
    expect(screen.getByRole('button', { name: 'Confirm rejection' })).toBeEnabled();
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
      /Approved.*Refresh to see the result/u,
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
      expect(screen.queryByRole('button', { name: 'Reload saved decision' }))
        .not.toBeInTheDocument();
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
    selectRejection();
    fireEvent.change(screen.getByRole('textbox', { name: "Overall rejection reason" }), {
      target: { value: 'The dependency evidence must be corrected.' },
    });
    fireEvent.click(screen.getByRole('button', { name: "Confirm rejection" }));

    const dialog = screen.getByRole('dialog', { name: "Reject and request revisions?" });
    expect(dialog).toHaveAccessibleDescription(expect.stringContaining(targetLabel));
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

  it.each([
    ['approval', 'approve', "Approve and publish", "Confirm approval and publication"],
    ['rejection', 'reject', "Confirm rejection", "Confirm rejection"],
  ] as const)('sends the analysis view token shown when the %s was prepared', async (
    _name,
    action,
    prepareLabel,
    confirmLabel,
  ) => {
    mocks.sendMutation.mockResolvedValueOnce({ schemaVersion: 1, data: {} });
    mocks.mutate.mockResolvedValue(undefined);
    const form = (analysisViewToken: string | null) => (
      <ReviewDecisionForm
        analysisViewToken={analysisViewToken}
        locatorOptions={locatorOptions}
        mutationToken={mutationToken}
        submissionId={submissionId}
        targetLabel={targetLabel}
      />
    );
    const view = render(form('analysis_view_shown'));
    if (action === 'reject') {
      selectRejection();
      fireEvent.change(screen.getByRole('textbox', { name: "Overall rejection reason" }), {
        target: { value: 'Needs another revision.' },
      });
    }
    fireEvent.click(screen.getByRole('button', { name: prepareLabel }));
    view.rerender(form('analysis_view_refreshed'));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: confirmLabel }));

    await waitFor(() => expect(mocks.sendMutation).toHaveBeenCalledTimes(1));
    expect(mocks.sendMutation.mock.calls[0]?.[0].body).toMatchObject({
      data: { action, analysisViewToken: 'analysis_view_shown' },
    });
  });

  it('omits the analysis view token when no analysis view is shown', async () => {
    mocks.sendMutation.mockResolvedValueOnce({ schemaVersion: 1, data: {} });
    mocks.mutate.mockResolvedValue(undefined);
    render(<ReviewDecisionForm analysisViewToken={null} locatorOptions={locatorOptions}
      mutationToken={mutationToken} submissionId={submissionId} targetLabel={targetLabel} />);
    fireEvent.click(screen.getByRole('button', { name: "Approve and publish" }));
    fireEvent.click(screen.getByRole('button', { name: "Confirm approval and publication" }));

    await waitFor(() => expect(mocks.sendMutation).toHaveBeenCalledTimes(1));
    expect(mocks.sendMutation.mock.calls[0]?.[0].body.data).not.toHaveProperty('analysisViewToken');
  });

  it('refreshes the analysis after the commit and keeps the decision current when that refresh fails', async () => {
    let commit: (value: unknown) => void = () => undefined;
    mocks.sendMutation.mockReturnValueOnce(new Promise((resolve) => { commit = resolve; }));
    mocks.mutate.mockResolvedValue(undefined);
    const onDecisionCommitted = vi.fn(async () => {
      throw new Error('Analysis GET unavailable');
    });
    render(<ReviewDecisionForm locatorOptions={locatorOptions} mutationToken={mutationToken}
      onDecisionCommitted={onDecisionCommitted} submissionId={submissionId} targetLabel={targetLabel} />);
    fireEvent.click(screen.getByRole('button', { name: "Approve and publish" }));
    fireEvent.click(screen.getByRole('button', { name: "Confirm approval and publication" }));

    await waitFor(() => expect(mocks.sendMutation).toHaveBeenCalledTimes(1));
    expect(onDecisionCommitted).not.toHaveBeenCalled();
    commit({ schemaVersion: 1, data: {} });

    expect(await screen.findByText("Approved. Publication is starting.")).toBeInTheDocument();
    expect(onDecisionCommitted).toHaveBeenCalledOnce();
    expect(screen.queryByText(/Refresh to see the result/u)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: "Reload saved decision" })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: "Approval decision saved" })).toBeDisabled();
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
    selectRejection();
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
