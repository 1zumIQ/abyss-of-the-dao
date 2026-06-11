import '@testing-library/jest-dom/vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ShareButton } from './ShareButton';

describe('ShareButton', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('creates a server-side short link and copies a markdown link containing the returned URL', async () => {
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

    render(<ShareButton characterName="苏媚" imageVersion="v50" />);

    await user.click(screen.getByRole('button', { name: '分享' }));
    await user.type(screen.getByPlaceholderText('填写自定义消息（可选）...'), '秘密内容');
    await user.click(screen.getByRole('button', { name: '分享到 Discord 并复制链接' }));

    await waitFor(() => expect(writeText).toHaveBeenCalledWith('[苏媚 - 《道渊》人物小全](https://example.test/share/abc123xyz)'));
    expect(fetch).toHaveBeenCalledWith(
      '/api/share',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ name: '苏媚', version: 'v50', rev: 1, message: '秘密内容' }),
      })
    );
    expect(writeText.mock.calls[0][0]).not.toContain('秘密内容');
  });

  it('creates a fragment share link with the selected setting text', async () => {
    const user = userEvent.setup();
    const writeText = vi.fn().mockResolvedValue(undefined);
    const fetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          id: 'frag123xyz',
          url: 'https://example.test/share/frag123xyz',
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

    render(
      <ShareButton
        characterName="林若悠"
        fragment={'## 角色信息\n- 功法/能力：空明幻体'}
        imageVersion="v49"
        triggerLabel="分享选中设定片段"
        dialogTitle="分享 林若悠 的设定片段"
      />
    );

    await user.click(screen.getByRole('button', { name: '分享选中设定片段' }));
    expect(screen.getByLabelText('选中的设定片段')).toHaveTextContent('功法/能力：空明幻体');
    await user.type(screen.getByPlaceholderText('填写自定义消息（可选）...'), '这段很关键');
    await user.click(screen.getByRole('button', { name: '分享到 Discord 并复制链接' }));

    await waitFor(() => expect(writeText).toHaveBeenCalledWith('[林若悠 的角色设定片段 - 《道渊》人物小全](https://example.test/share/frag123xyz)'));
    expect(fetch).toHaveBeenCalledWith(
      '/api/share',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({
          name: '林若悠',
          version: 'v49',
          message: '这段很关键',
          rev: 2,
          fragment: '## 角色信息\n- 功法/能力：空明幻体',
        }),
      })
    );
  });
});
