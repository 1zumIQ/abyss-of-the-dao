import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { ShareButton } from './ShareButton';
import { Button } from '@daoyuan/ui/button';
import { ToastProvider, useToast } from '@/shared/ui';
import { SharingClientProvider } from '@/modules/catalog/sharing/client';

const mockCreateShareAction = vi.fn();

function SharingTestProvider({ children }: { children: React.ReactNode }) {
  const { showToast } = useToast();
  return (
    <SharingClientProvider
      dependencies={{
        ButtonComponent: Button,
        createShare: mockCreateShareAction,
        showToast,
      }}
    >
      {children}
    </SharingClientProvider>
  );
}

function renderShareButton(node: React.ReactNode) {
  return render(
    <ToastProvider>
      <SharingTestProvider>{node}</SharingTestProvider>
    </ToastProvider>,
  );
}

describe('ShareButton', () => {
  afterEach(() => {
    mockCreateShareAction.mockReset();
    vi.restoreAllMocks();
  });

  it('creates a server-side short link and copies a markdown link containing the returned URL', async () => {
    const user = userEvent.setup();
    const writeText = vi.fn().mockResolvedValue(undefined);
    mockCreateShareAction.mockResolvedValue({
      id: 'abc123xyz',
      url: 'https://example.test/share/abc123xyz',
      expiresInSeconds: 60 * 60 * 24 * 30,
    });

    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });

    renderShareButton(<ShareButton characterName="苏媚" version="v50" portrait="female" />);

    await user.click(screen.getByRole('button', { name: "Share" }));
    await user.type(screen.getByPlaceholderText("Add a custom message (optional)…"), '秘密内容');
    await user.click(screen.getByRole('button', { name: "Share to Discord and copy link" }));

    await waitFor(() => expect(writeText).toHaveBeenCalledWith('[苏媚 - Daoyuan WIKI](https://example.test/share/abc123xyz)'));
    expect(screen.getByRole('status')).toHaveTextContent("Link copied to clipboard");
    expect(mockCreateShareAction).toHaveBeenCalledWith({
      name: '苏媚',
      version: 'v50',
      rev: 1,
      portrait: 'female',
      message: '秘密内容',
    });
    expect(writeText.mock.calls[0][0]).not.toContain('秘密内容');
  });

  it('creates a fragment share link with the selected setting text', async () => {
    const user = userEvent.setup();
    const writeText = vi.fn().mockResolvedValue(undefined);
    mockCreateShareAction.mockResolvedValue({
      id: 'frag123xyz',
      url: 'https://example.test/share/frag123xyz',
      expiresInSeconds: 60 * 60 * 24 * 30,
    });

    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });

    renderShareButton(
      <ShareButton
        characterName="林若悠"
        fragment={'## 角色信息\n- 功法/能力：空明幻体'}
        version="v49"
        triggerLabel="Share selected lore"
        dialogTitle="Share a lore excerpt from 林若悠"
      />
    );

    await user.click(screen.getByRole('button', { name: "Share selected lore" }));
    expect(screen.getByLabelText("Selected lore excerpt")).toHaveTextContent('功法/能力：空明幻体');
    await user.type(screen.getByPlaceholderText("Add a custom message (optional)…"), '这段很关键');
    await user.click(screen.getByRole('button', { name: "Share to Discord and copy link" }));

    await waitFor(() => expect(writeText).toHaveBeenCalledWith('[林若悠 character lore excerpt - Daoyuan WIKI](https://example.test/share/frag123xyz)'));
    expect(mockCreateShareAction).toHaveBeenCalledWith({
      name: '林若悠',
      version: 'v49',
      message: '这段很关键',
      rev: 2,
      fragment: '## 角色信息\n- 功法/能力：空明幻体',
    });
  });
});
