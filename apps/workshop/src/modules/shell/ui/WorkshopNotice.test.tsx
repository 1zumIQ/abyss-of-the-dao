/** @vitest-environment jsdom */
import { fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';

import { WorkshopNotice, WorkshopNoticeRegion } from './WorkshopNotice';

function Notices() {
  const [open, setOpen] = useState(true);
  return <WorkshopNoticeRegion>
    <main>
      <h1>预览内容</h1>
      {open ? <WorkshopNotice floating role="alert" label="目录错误" onDismiss={() => setOpen(false)}>
        目录暂不可用
      </WorkshopNotice> : null}
      <WorkshopNotice floating role="status" label="应用进度">正在写入</WorkshopNotice>
      <WorkshopNotice>页面说明</WorkshopNotice>
    </main>
  </WorkshopNoticeRegion>;
}

describe('shared Workshop notice region', () => {
  it('keeps concurrent notices outside page content and dismisses only their owner', () => {
    render(<Notices />);
    const notices = within(screen.getByRole('region', { name: '页面通知' }));
    const content = within(screen.getByRole('main'));
    expect(notices.getByRole('alert', { name: '目录错误' })).toHaveTextContent('目录暂不可用');
    expect(notices.getByRole('status', { name: '应用进度' })).toHaveTextContent('正在写入');
    expect(content.queryByRole('alert')).not.toBeInTheDocument();
    expect(content.queryByRole('status')).not.toBeInTheDocument();
    expect(content.getByText('页面说明')).toBeVisible();
    fireEvent.click(notices.getByRole('button', { name: '关闭提示' }));
    expect(notices.queryByRole('alert')).not.toBeInTheDocument();
    expect(notices.getByRole('status')).toHaveTextContent('正在写入');
  });
});
