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
    fireEvent.change(screen.getByRole('textbox', { name: '审核备注（可选）' }), {
      target: { value: '保留这段审核备注' },
    });
    fireEvent.click(screen.getByRole('button', { name: '批准并发布' }));
    fireEvent.click(screen.getByRole('button', { name: '确认批准并发布' }));

    const message = await screen.findByText(/当前发布检查未通过/u);
    expect(message).toHaveTextContent(/本次未能批准/u);
    expect(message).toHaveTextContent(/依赖结果来自提交时/u);
    expect(message).toHaveTextContent(/复制诊断信息反馈/u);
    expect(message).toHaveTextContent(/确认需要调整依赖后.*驳回.*作者修订/u);
    expect(message).not.toHaveTextContent(/重新读取|刷新/u);
    expect(screen.getByRole('textbox', { name: '审核备注（可选）' })).toHaveValue('保留这段审核备注');
    expect(screen.getByRole('button', { name: '批准并发布' })).toBeEnabled();
    expect(screen.getByRole('button', { name: '确认驳回' })).toBeEnabled();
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
    fireEvent.change(screen.getByRole('textbox', { name: '整版驳回原因' }), {
      target: { value: '请补充作品简介' },
    });
    fireEvent.click(screen.getByRole('button', { name: '添加定位问题' }));
    fireEvent.change(screen.getByRole('textbox', { name: '问题说明' }), {
      target: { value: '这个字段需要补充' },
    });
    fireEvent.click(screen.getByText('精确定位（可选）'));
    fireEvent.change(screen.getByRole('textbox', { name: '字段路径' }), {
      target: { value: '/missing_field' },
    });
    fireEvent.click(screen.getByRole('button', { name: '确认驳回' }));
    fireEvent.click(screen.getByRole('button', { name: '确认驳回' }));

    const message = await screen.findByText(/反馈指向的内容或位置无效/u);
    expect(message).toHaveTextContent(/未保存.*重新选择反馈目标/u);
    expect(message).toHaveTextContent(/移除.*整版驳回原因/u);
    expect(screen.getByRole('textbox', { name: '整版驳回原因' })).toHaveValue('请补充作品简介');
    expect(screen.getByRole('textbox', { name: '问题说明' })).toHaveValue('这个字段需要补充');
    expect(screen.getByRole('textbox', { name: '字段路径' })).toHaveValue('/missing_field');
    expect(screen.getByText(/01890d57-02d8-7cc1-98a1-123456789aff/u)).toBeInTheDocument();
    expect(screen.queryByText('private locator detail')).not.toBeInTheDocument();
    expect(mocks.mutate).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: '移除第 1 个定位问题' }));
    fireEvent.click(screen.getByRole('button', { name: '确认驳回' }));
    fireEvent.click(screen.getByRole('button', { name: '确认驳回' }));
    expect(await screen.findByRole('button', { name: '驳回决定已保存' })).toBeDisabled();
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

    fireEvent.click(screen.getByRole('button', { name: '批准并发布' }));
    fireEvent.click(screen.getByRole('button', { name: '确认批准并发布' }));

    expect(await screen.findByText(
      'MOD 作者当前没有发布资格，无法批准这次提交；仍可将其驳回。',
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

    fireEvent.change(screen.getByRole('textbox', { name: '审核备注（可选）' }), {
      target: { value: 'Looks good' },
    });
    fireEvent.click(screen.getByRole('button', {
      name: '批准并发布',
    }));
    expect(mocks.sendMutation).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', {
      name: '确认批准并发布',
    }));

    expect(await screen.findByText(
      /批准已保存.*页面未能读取最新状态/u,
    )).toBeInTheDocument();
    const committedButton = screen.getByRole('button', {
      name: '批准决定已保存',
    });
    expect(committedButton).toBeDisabled();
    fireEvent.click(committedButton);
    expect(mocks.sendMutation).toHaveBeenCalledTimes(1);
    expect(mocks.sendMutation.mock.calls[0]?.[0].body).toMatchObject({
      schemaVersion: 1,
      data: { action: 'approve', note: 'Looks good' },
    });

    fireEvent.click(screen.getByRole('button', {
      name: '重新读取已保存决定',
    }));
    await waitFor(() => {
      expect(screen.getByText('审核决定已保存，最新状态已重新读取。'))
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
      name: '批准并发布',
    });
    trigger.focus();
    fireEvent.click(trigger);

    const dialog = screen.getByRole('dialog', { name: '批准并启动发布？' });
    expect(dialog).toHaveAccessibleDescription(
      new RegExp(`目标：${targetLabel}`, 'u'),
    );
    expect(dialog).toHaveAccessibleDescription(
      /不可撤销：批准后不能把这次提交改为驳回/u,
    );
    fireEvent.click(screen.getByRole('button', { name: '取消' }));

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
      name: '批准并发布',
    }));
    expect(screen.getByRole('dialog', { name: '批准并启动发布？' }))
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
      expect(screen.queryByRole('dialog', { name: '批准并启动发布？' }))
        .not.toBeInTheDocument();
    });
    expect(screen.getByRole('button', {
      name: '批准并发布',
    })).toBeDisabled();
    view.rerender(
      <ReviewDecisionForm
        locatorOptions={locatorOptions}
        mutationToken={mutationToken}
        submissionId={submissionId}
        targetLabel={targetLabel}
      />,
    );
    expect(screen.queryByRole('dialog', { name: '批准并启动发布？' }))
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
    fireEvent.change(screen.getByRole('textbox', { name: '整版驳回原因' }), {
      target: { value: 'The dependency evidence must be corrected.' },
    });
    fireEvent.click(screen.getByRole('button', { name: '确认驳回' }));

    const dialog = screen.getByRole('dialog', { name: '驳回并要求修订？' });
    expect(dialog).toHaveAccessibleDescription(
      /后果：驳回原因与精确反馈会永久保存/u,
    );
    expect(mocks.sendMutation).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: '确认驳回' }));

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
    const add = screen.getByRole('button', { name: '添加定位问题' });
    fireEvent.click(add);
    fireEvent.click(add);

    const firstRemove = screen.getByRole('button', {
      name: '移除第 1 个定位问题',
    });
    firstRemove.focus();
    fireEvent.click(firstRemove);

    await waitFor(() => {
      expect(screen.getByRole('button', {
        name: '移除第 1 个定位问题',
      })).toHaveFocus();
    });
    fireEvent.click(screen.getByRole('button', {
      name: '移除第 1 个定位问题',
    }));
    await waitFor(() => expect(add).toHaveFocus());
  });
});
