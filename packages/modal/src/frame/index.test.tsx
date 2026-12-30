import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { ModalFrame, ModalFrameSlot } from './index';

describe('ModalFrame', () => {
  it('does not take focus back from a reader who moved it before the first layout', () => {
    let reportLayout: (() => void) | undefined;
    vi.stubGlobal('ResizeObserver', class {
      constructor(private report: () => void) {}
      observe() { reportLayout = this.report; }
      disconnect() { reportLayout = undefined; }
    });
    try {
      render(
        <ModalFrame ariaLabel="云海访客" onRequestClose={() => {}}>
          <button type="button">阅读</button>
        </ModalFrame>,
      );
      const action = screen.getByRole('button', { name: '阅读' });
      action.focus();
      reportLayout!();
      expect(action).toHaveFocus();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('focuses its close control, contains Tab, closes with Escape, and restores focus', async () => {
    const onRequestClose = vi.fn();
    const opener = document.createElement('button');
    opener.textContent = '打开详情';
    document.body.append(opener);
    opener.focus();

    const { unmount } = render(
      <ModalFrame ariaLabel="云海访客" onRequestClose={onRequestClose}>
        <a href="/first">第一项</a>
        <button type="button">最后一项</button>
      </ModalFrame>,
    );

    expect(screen.getByRole('button', { name: 'Close details' })).toHaveFocus();
    screen.getByRole('button', { name: '最后一项' }).focus();
    fireEvent.keyDown(document, { key: 'Tab' });
    expect(screen.getByRole('button', { name: 'Close details' })).toHaveFocus();

    const preventedEscape = new KeyboardEvent('keydown', {
      key: 'Escape',
      bubbles: true,
      cancelable: true,
    });
    preventedEscape.preventDefault();
    document.dispatchEvent(preventedEscape);
    expect(onRequestClose).not.toHaveBeenCalled();

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onRequestClose).toHaveBeenCalledTimes(1);

    unmount();
    await Promise.resolve();
    expect(opener).toHaveFocus();
    opener.remove();
  });

  it('lets the ready dialog finish a backdrop press that started while loading', () => {
    const cancel = vi.fn();
    const close = vi.fn();
    const view = render(
      <ModalFrameSlot onDismiss={cancel}>
        <section role="dialog" aria-busy="true" />
      </ModalFrameSlot>,
    );
    const backdrop = screen.getByRole('presentation');
    fireEvent.pointerDown(backdrop);
    view.rerender(
      <ModalFrameSlot>
        <ModalFrame ariaLabel="云海访客" onRequestClose={close}>正文</ModalFrame>
      </ModalFrameSlot>,
    );
    fireEvent.pointerUp(backdrop);
    fireEvent.click(backdrop);
    expect(close).toHaveBeenCalledOnce();
    expect(cancel).not.toHaveBeenCalled();
  });

  it('dismisses only a complete backdrop press and keeps dialog presses open', () => {
    const onRequestClose = vi.fn();
    render(
      <ModalFrame ariaLabel="云海访客" onRequestClose={onRequestClose}>
        <p>正文</p>
      </ModalFrame>,
    );
    const backdrop = screen.getByRole('presentation');
    const dialog = screen.getByRole('dialog', { name: '云海访客' });

    fireEvent.pointerDown(backdrop);
    fireEvent.pointerUp(dialog);
    fireEvent.click(dialog);
    expect(onRequestClose).not.toHaveBeenCalled();

    fireEvent.pointerDown(dialog);
    fireEvent.pointerUp(backdrop);
    fireEvent.click(backdrop);
    expect(onRequestClose).not.toHaveBeenCalled();

    fireEvent.pointerDown(backdrop);
    fireEvent.pointerUp(backdrop);
    fireEvent.click(backdrop);
    expect(onRequestClose).toHaveBeenCalledTimes(1);
  });

  it('orders an app action before close in the modal focus sequence', async () => {
    const onRequestClose = vi.fn();
    const { unmount } = render(
      <ModalFrame
        ariaLabel="云海访客"
        onRequestClose={onRequestClose}
        controls={<button type="button">在应用中查看</button>}
      >
        <p>正文</p>
      </ModalFrame>,
    );

    const appAction = screen.getByRole('button', { name: '在应用中查看' });
    const close = screen.getByRole('button', { name: 'Close details' });
    expect(close).toHaveFocus();

    fireEvent.keyDown(document, { key: 'Tab' });
    expect(appAction).toHaveFocus();
    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true });
    expect(close).toHaveFocus();

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onRequestClose).toHaveBeenCalledTimes(1);

    unmount();
    await Promise.resolve();
  });

});
