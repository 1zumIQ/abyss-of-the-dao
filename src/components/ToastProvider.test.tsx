import { act, fireEvent, render, screen } from '@testing-library/react';
import { ToastProvider, useToast } from './ToastProvider';

function ToastProbe() {
  const { showToast } = useToast();
  return (
    <button
      type="button"
      onClick={() => showToast({ message: '保存成功', tone: 'success', duration: 1_000 })}
    >
      show toast
    </button>
  );
}

describe('ToastProvider', () => {
  it('uses one viewport and owns toast expiration', () => {
    jest.useFakeTimers();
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

      act(() => jest.advanceTimersByTime(999));
      expect(screen.getByRole('status')).toBeInTheDocument();

      act(() => jest.advanceTimersByTime(1));
      expect(screen.queryByRole('status')).not.toBeInTheDocument();
    } finally {
      jest.useRealTimers();
    }
  });
});
