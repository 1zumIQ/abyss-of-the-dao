import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ShareButton } from './ShareButton';

describe('ShareButton', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('creates a server-side short link and copies only the returned URL', async () => {
    const user = userEvent.setup();
    const writeText = vi.fn().mockResolvedValue(undefined);
    const fetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          id: 'abc123xyz',
          url: 'https://example.test/share/abc123xyz',
          expiresInSeconds: 60 * 60 * 24 * 30,
        }),
        {
          status: 201,
          headers: { 'Content-Type': 'application/json' },
        }
      )
    );

    vi.stubGlobal('fetch', fetch);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });

    render(<ShareButton characterName="苏媚" />);

    await user.click(screen.getByRole('button', { name: '分享' }));
    await user.type(screen.getByPlaceholderText('填写自定义消息（可选）...'), '秘密内容');
    await user.click(screen.getByRole('button', { name: '分享到 Discord 并复制链接' }));

    await waitFor(() => expect(writeText).toHaveBeenCalledWith('https://example.test/share/abc123xyz'));
    expect(fetch).toHaveBeenCalledWith(
      '/api/share',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ name: '苏媚', message: '秘密内容' }),
      })
    );
    expect(writeText.mock.calls[0][0]).not.toContain('苏媚');
    expect(writeText.mock.calls[0][0]).not.toContain('秘密内容');
  });
});
