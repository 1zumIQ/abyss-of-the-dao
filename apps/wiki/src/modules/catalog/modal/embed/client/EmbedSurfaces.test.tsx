import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  createEmbedCloseMessage,
  encodeDaoyuanEmbedMessage,
} from '@daoyuan/catalog/embed/protocol/messages';
import { EmbedCloseSurface } from './EmbedCloseSurface';
import { EmbedWikiLink } from '@/modules/catalog/modal/ui/EmbedWikiLink';

const originalParentDescriptor = Object.getOwnPropertyDescriptor(window, 'parent');

describe('embed modal surfaces', () => {
  afterEach(() => {
    if (originalParentDescriptor) {
      Object.defineProperty(window, 'parent', originalParentDescriptor);
    }
  });

  it('posts the locked close message from the close surface', async () => {
    const user = userEvent.setup();
    const postMessage = vi.fn();
    Object.defineProperty(window, 'parent', {
      configurable: true,
      value: { postMessage } as unknown as Window,
    });

    render(<EmbedCloseSurface title="未找到嵌入内容" description="宿主页面仍可继续浏览。" />);
    await user.click(screen.getByRole('button', { name: "Close embedded window" }));

    expect(postMessage).toHaveBeenCalledWith(
      encodeDaoyuanEmbedMessage(createEmbedCloseMessage()),
      '*',
    );
  });

  it('renders the external wiki link contract', () => {
    render(<EmbedWikiLink href="/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0" />);

    expect(screen.getByRole('link', { name: "Open in Daoyuan WIKI" })).toHaveAttribute(
      'href',
      '/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0',
    );
    expect(screen.getByRole('link', { name: "Open in Daoyuan WIKI" })).toHaveAttribute('target', '_blank');
    expect(screen.getByRole('link', { name: "Open in Daoyuan WIKI" })).toHaveAttribute('rel', 'noopener noreferrer');
  });
});
