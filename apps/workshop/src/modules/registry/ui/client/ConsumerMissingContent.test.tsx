/** @vitest-environment jsdom */

import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { ConsumerMissingContent } from './ConsumerMissingContent';

describe('ConsumerMissingContent', () => {
  it('offers browser guidance for unsupported verification without blaming the directory', () => {
    render(<ConsumerMissingContent unavailable failureReason="CRYPTO_ALGORITHM_UNSUPPORTED" onRetry={vi.fn()} />);
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('更新浏览器');
    expect(alert).toHaveTextContent('独立浏览器');
    expect(alert).not.toHaveTextContent('信任配置不一致');
    expect(alert).not.toHaveTextContent('等待站点更新');
  });

  it('renders checking as a busy live loading status instead of a not-found state', () => {
    render(<ConsumerMissingContent checking />);

    const status = screen.getByRole('status');
    expect(status).not.toHaveAttribute('aria-busy');
    expect(status).toHaveAttribute('aria-live', 'polite');
    expect(screen.getByRole('heading', { name: '正在查找公开内容' }))
      .toBeInTheDocument();
    expect(screen.queryByText('没有找到这个公开内容'))
      .not.toBeInTheDocument();
    expect(screen.queryByText('公开目录暂时无法加载'))
      .not.toBeInTheDocument();
  });

  it('offers an in-place retry when the public directory is unavailable', () => {
    const onRetry = vi.fn();
    const view = render(<ConsumerMissingContent checking />);

    view.rerender(<ConsumerMissingContent unavailable onRetry={onRetry} />);

    expect(screen.getByRole('alert')).toHaveTextContent(
      '公开目录暂时无法加载',
    );
    expect(screen.getByRole('heading', {
      name: '公开目录暂时无法加载',
    })).toBeInTheDocument();
    expect(screen.getByText('暂时无法确认公开目录状态。请稍后重试，无需刷新页面。'))
      .toBeInTheDocument();
    expect(screen.getByRole('button', {
      name: '重新加载公开目录',
    })).toHaveAttribute('type', 'button');
    fireEvent.click(screen.getByRole('button', {
      name: '重新加载公开目录',
    }));
    expect(onRetry).toHaveBeenCalledOnce();
    expect(screen.getByRole('link', {
      name: '返回公开目录',
    })).toHaveAttribute('href', '/workshop');
  });

  it('explains a trust failure without exposing verification material', () => {
    render(
      <ConsumerMissingContent
        failureReason="DESCRIPTOR_TRUST_MISMATCH"
        unavailable
        onRetry={vi.fn()}
      />,
    );

    expect(screen.getByRole('heading', {
      name: '公开目录安全校验未通过',
    })).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent(
      '当前页面与公开目录的信任配置不一致',
    );
    expect(screen.getByRole('alert')).not.toHaveTextContent('keyId');
    expect(screen.getByRole('alert')).not.toHaveTextContent('signature');
  });

  it('uses a real page heading for a settled not-found state', () => {
    render(<ConsumerMissingContent />);

    expect(screen.getByRole('heading', {
      level: 1,
      name: '没有找到这个公开内容',
    })).toBeInTheDocument();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });
});
