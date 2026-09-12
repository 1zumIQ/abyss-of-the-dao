/** @vitest-environment jsdom */
import { act, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { WorkshopPreviewFailureNotices } from './WorkshopPreviewFailureNotices';

import { WorkshopNoticeRegion } from '@/modules/shell/ui/WorkshopNotice';

const renderWithNotices = (ui: Parameters<typeof render>[0]) => render(ui, { wrapper: WorkshopNoticeRegion });

const failureId = 'e34c4d4a-44fe-4396-b124-946c000d6f26';

describe('Workshop preview failure feedback', () => {
  it('keeps both asynchronous failures discoverable and clears the warning on recovery', async () => {
    const view = renderWithNotices(<WorkshopPreviewFailureNotices actionError={null} registry={{ status: 'idle', source: null, error: null }} />);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    view.rerender(<WorkshopPreviewFailureNotices
      registry={{ status: 'unavailable', source: null, error: {
        code: 'registry-unavailable', category: 'registry', message: '无法读取公开目录', retryable: true, stage: null, failureId,
      } }}
      actionError={{ code: 'card-invalid', category: 'input', message: '角色文件无效，请重新选择', retryable: false, stage: null }}
    />);
    expect(screen.getByRole('alert')).toHaveTextContent('预览目录暂不可用');
    expect(screen.getByText(/无法读取公开目录；角色文件无效/)).toBeInTheDocument();
    for (const disclosure of screen.getAllByText('诊断信息')) fireEvent.click(disclosure);
    expect(screen.getByText(new RegExp(failureId))).toBeInTheDocument();
    await act(async () => {
      view.rerender(<WorkshopPreviewFailureNotices actionError={null} registry={{ status: 'idle', source: null, error: null }} />);
    });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.queryByText(/无法读取公开目录/)).not.toBeInTheDocument();
  });
  it('dismisses the current warning and shows later failures, including after recovery', () => {
    const error = { code: 'card-invalid' as const, category: 'input' as const,
      message: '角色文件无效', retryable: false, stage: null };
    const registry = { status: 'idle' as const, source: null, error: null };
    const view = renderWithNotices(<WorkshopPreviewFailureNotices actionError={error} registry={registry} />);
    expect(screen.getByRole('region', { name: '页面通知' })).toContainElement(screen.getByRole('alert'));
    fireEvent.click(screen.getByRole('button', { name: '关闭预览提示' }));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    view.rerender(<WorkshopPreviewFailureNotices actionError={error} registry={registry} />);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    view.rerender(<WorkshopPreviewFailureNotices actionError={null} registry={registry} />);
    view.rerender(<WorkshopPreviewFailureNotices actionError={error} registry={registry} />);
    expect(screen.getByRole('alert')).toHaveTextContent('角色文件无效');
  });

});
