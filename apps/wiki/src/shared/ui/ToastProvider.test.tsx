import { describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { ToastProvider, useToast } from './ToastProvider';

function ToastProbe() {
  const { showToast } = useToast();
  return (
    <>
      <button
        type="button"
        onClick={() => showToast({ message: '保存成功', tone: 'success', duration: 1_000 })}
      >
        show toast
      </button>
      <button
        type="button"
        onClick={() => showToast({ message: '保存失败', tone: 'error', duration: 1_000 })}
      >
        show error toast
      </button>
    </>
  );
}

describe('ToastProvider', () => {
  it('uses one viewport and owns toast expiration', () => {
    vi.useFakeTimers();
    try {
      render(
        <ToastProvider>
          <ToastProbe />
        </ToastProvider>,
      );

      fireEvent.click(screen.getByRole('button', { name: 'show toast' }));

      const toast = screen.getByRole('status');
      expect(toast).toHaveClass('c-toast');
      expect(toast).toHaveAttribute('data-tone', 'success');
      expect(toast).toHaveTextContent('保存成功');

      act(() => vi.advanceTimersByTime(999));
      expect(screen.getByRole('status')).toBeInTheDocument();

      act(() => vi.advanceTimersByTime(1));
      expect(screen.queryByRole('status')).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it('announces error toasts assertively via role="alert"', () => {
    render(
      <ToastProvider>
        <ToastProbe />
      </ToastProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'show error toast' }));

    const toast = screen.getByRole('alert');
    expect(toast).toHaveClass('c-toast');
    expect(toast).toHaveAttribute('data-tone', 'error');
    expect(toast).toHaveTextContent('保存失败');
    expect(toast).not.toHaveAttribute('aria-live');
  });
});
