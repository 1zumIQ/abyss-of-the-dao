/** @vitest-environment jsdom */

import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';

import {
  HighRiskConfirmDialog,
  highRiskConfirmationDescription,
  type HighRiskConfirmationPolicy,
} from './HighRiskConfirmDialog';

const policy: HighRiskConfirmationPolicy = {
  title: '封禁发布者？',
  confirmLabel: '确认封禁',
  targetLabel: '@snow（pub_v1_snow）',
  consequence: '该账号将不能继续执行 Workshop 写操作',
  irreversibility: '本次安全操作记录会永久保留',
  selfActionWarning: '这是你当前登录的账号，确认后当前会话会失去写权限',
};

function Harness({ onConfirm }: Readonly<{ onConfirm: () => void }>) {
  const [open, setOpen] = useState(true);
  return (
    <HighRiskConfirmDialog
      onConfirm={onConfirm}
      onOpenChange={setOpen}
      open={open}
      policy={policy}
    />
  );
}

describe('HighRiskConfirmDialog', () => {
  it('presents the target, consequence, irreversibility, and self-action warning', () => {
    render(<Harness onConfirm={() => undefined} />);

    expect(screen.getByRole('dialog')).toHaveAccessibleDescription(
      highRiskConfirmationDescription(policy),
    );
    expect(screen.getByText(/目标：@snow/)).toHaveTextContent(
      '后果：该账号将不能继续执行 Workshop 写操作',
    );
    expect(screen.getByText(/目标：@snow/)).toHaveTextContent(
      '不可撤销：本次安全操作记录会永久保留',
    );
    expect(screen.getByText(/目标：@snow/)).toHaveTextContent(
      '自操作警告：这是你当前登录的账号',
    );
  });

  it('requires the explicit confirmation action and reports cancellation separately', () => {
    const onConfirm = vi.fn();
    render(<Harness onConfirm={onConfirm} />);

    fireEvent.click(screen.getByRole('button', { name: '取消' }));
    expect(onConfirm).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('runs the operation only from the confirmation button', () => {
    const onConfirm = vi.fn();
    render(<Harness onConfirm={onConfirm} />);

    fireEvent.click(screen.getByRole('button', { name: '确认封禁' }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });
});
