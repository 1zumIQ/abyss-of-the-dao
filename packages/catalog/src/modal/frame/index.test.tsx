import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { ModalFrame } from './index';

describe('ModalFrame', () => {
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

    expect(screen.getByRole('button', { name: '关闭详情' })).toHaveFocus();
    screen.getByRole('button', { name: '最后一项' }).focus();
    fireEvent.keyDown(document, { key: 'Tab' });
    expect(screen.getByRole('button', { name: '关闭详情' })).toHaveFocus();

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onRequestClose).toHaveBeenCalledTimes(1);

    unmount();
    await Promise.resolve();
    expect(opener).toHaveFocus();
    opener.remove();
  });

  it('dismisses only a complete backdrop press and keeps dialog presses open', () => {
    const onRequestClose = vi.fn();
    const { container } = render(
      <ModalFrame ariaLabel="云海访客" onRequestClose={onRequestClose}>
        <p>正文</p>
      </ModalFrame>,
    );
    const backdrop = container.firstElementChild as HTMLElement;
    const dialog = screen.getByRole('dialog', { name: '云海访客' });

    fireEvent.pointerDown(backdrop);
    fireEvent.pointerUp(dialog);
    fireEvent.click(dialog);
    expect(onRequestClose).not.toHaveBeenCalled();

    fireEvent.pointerDown(backdrop);
    fireEvent.pointerUp(backdrop);
    fireEvent.click(backdrop);
    expect(onRequestClose).toHaveBeenCalledTimes(1);
  });
});
