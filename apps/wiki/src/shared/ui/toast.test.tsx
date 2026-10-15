import { describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { ToastProvider, useToast } from '@daoyuan/ui/toast';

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
  it('shows a toast message and expires it after its duration', () => {
    vi.useFakeTimers();
    try {
      render(
        <ToastProvider>
          <ToastProbe />
        </ToastProvider>,
      );

      fireEvent.click(screen.getByRole('button', { name: 'show toast' }));
      expect(screen.getByText('保存成功')).toBeInTheDocument();

      act(() => vi.advanceTimersByTime(999));
      expect(screen.getByText('保存成功')).toBeInTheDocument();

      act(() => vi.advanceTimersByTime(1));
      expect(screen.queryByText('保存成功')).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it('announces error toasts assertively', () => {
    render(
      <ToastProvider>
        <ToastProbe />
      </ToastProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'show error toast' }));

    expect(screen.getByRole('alert')).toHaveTextContent('保存失败');
  });
});
