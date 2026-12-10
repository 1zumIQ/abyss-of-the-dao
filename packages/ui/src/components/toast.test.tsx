// @vitest-environment jsdom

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

function ControlledToastProbe({ onDismiss }: { onDismiss?: () => void }) {
  const { showToast, closeToast } = useToast();
  return (
    <>
      <button
        type="button"
        onClick={() => showToast({
          id: 'controlled',
          message: '目录已过期',
          tone: 'warning',
          persistent: true,
          onDismiss,
        })}
      >
        show persistent
      </button>
      <button
        type="button"
        onClick={() => showToast({
          id: 'controlled',
          message: '目录已刷新',
          tone: 'warning',
          persistent: true,
          onDismiss,
        })}
      >
        update persistent
      </button>
      <button type="button" onClick={() => closeToast('controlled')}>
        close persistent
      </button>
    </>
  );
}

describe('ToastProvider', () => {
  it('shows a toast message and expires it after its duration', () => {
    // Exception: the expiry timer is @base-ui/react/toast's own, scheduled on
    // the global setTimeout with no clock to pass, so this test fakes it.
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

  it('keeps persistent toasts until dismissed and announces warnings assertively', () => {
    // Exception: @base-ui/react/toast schedules expiry on the global
    // setTimeout; faking it shows a persistent toast never arms one.
    vi.useFakeTimers();
    try {
      render(
        <ToastProvider>
          <ControlledToastProbe />
        </ToastProvider>,
      );

      fireEvent.click(screen.getByRole('button', { name: 'show persistent' }));
      expect(screen.getByRole('alert')).toHaveTextContent('目录已过期');

      act(() => vi.advanceTimersByTime(60_000));
      expect(screen.getByRole('alert')).toHaveTextContent('目录已过期');
    } finally {
      vi.useRealTimers();
    }
  });

  it('updates a toast in place when its id is reused', () => {
    render(
      <ToastProvider>
        <ControlledToastProbe />
      </ToastProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'show persistent' }));
    fireEvent.click(screen.getByRole('button', { name: 'update persistent' }));

    expect(screen.getByRole('alert')).toHaveTextContent('目录已刷新');
    expect(screen.queryByText('目录已过期')).not.toBeInTheDocument();
    expect(screen.getAllByRole('alertdialog', { hidden: true })).toHaveLength(1);
  });

  it('closes a toast programmatically and notifies onDismiss', () => {
    const onDismiss = vi.fn();
    render(
      <ToastProvider>
        <ControlledToastProbe onDismiss={onDismiss} />
      </ToastProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'show persistent' }));
    expect(screen.getByRole('alert')).toHaveTextContent('目录已过期');

    fireEvent.click(screen.getByRole('button', { name: 'close persistent' }));
    expect(screen.queryByText('目录已过期')).not.toBeInTheDocument();
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });
});
