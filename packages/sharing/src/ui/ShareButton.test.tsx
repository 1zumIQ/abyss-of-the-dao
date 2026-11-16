import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { ShareButton } from './ShareButton';
import { Button } from '@daoyuan/ui/button';
import { ToastProvider, useToast } from '@daoyuan/ui/toast';
import { SharingClientProvider } from '@daoyuan/sharing/client';

const mockCreateShareAction = vi.fn();

function SharingTestProvider({ children }: { children: React.ReactNode }) {
  const { showToast } = useToast();
  return (
    <SharingClientProvider
      dependencies={{
        ButtonComponent: Button,
        createShare: mockCreateShareAction,
        formatLinkTitle: (title) => `${title} - Daoyuan WIKI`,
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

function deferred<Value>() {
  let resolve!: (value: Value) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<Value>((settle, fail) => { resolve = settle; reject = fail; });
  return { promise, resolve, reject };
}

function failLegacyCopy() {
  Object.defineProperty(document, 'execCommand', { configurable: true, value: vi.fn(() => false) });
}

describe('ShareButton', () => {
  afterEach(() => {
    mockCreateShareAction.mockReset();
    vi.restoreAllMocks();
    Reflect.deleteProperty(document, 'execCommand');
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
    await user.type(screen.getByPlaceholderText("Message (optional)…"), '秘密内容');
    await user.click(screen.getByRole('button', { name: "Share to Discord and copy link" }));

    await waitFor(() => expect(writeText).toHaveBeenCalledWith('[苏媚 - Daoyuan WIKI](https://example.test/share/abc123xyz)'));
    expect(screen.getByText("Link copied")).toBeInTheDocument();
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
    await user.type(screen.getByPlaceholderText("Message (optional)…"), '这段很关键');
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

  it('keeps a created link available and retries only the copy when copying fails', async () => {
    const user = userEvent.setup();
    const writeText = vi.fn()
      .mockRejectedValueOnce(new DOMException('Denied', 'NotAllowedError'))
      .mockResolvedValueOnce(undefined);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    mockCreateShareAction.mockResolvedValue({
      id: 'abc123xyz',
      url: 'https://example.test/share/abc123xyz',
      expiresInSeconds: 60,
    });
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });

    renderShareButton(<ShareButton characterName="苏媚" version="v50" />);
    await user.click(screen.getByRole('button', { name: 'Share' }));
    await user.click(screen.getByRole('button', { name: 'Share to Discord and copy link' }));

    const manual = await screen.findByRole<HTMLTextAreaElement>('textbox', { name: 'Share link' });
    expect(manual.value).toBe('[苏媚 - Daoyuan WIKI](https://example.test/share/abc123xyz)');
    expect(screen.getByRole('status')).toHaveTextContent('Link created');
    expect(screen.queryByText('Couldn’t create link. Try again later.')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Share to Discord and copy link' }));

    expect(await screen.findByText('Link copied')).toBeInTheDocument();
    expect(mockCreateShareAction).toHaveBeenCalledOnce();
    expect(writeText).toHaveBeenCalledTimes(2);
  });

  it('holds the message while creating so a recovered link never stands in for an edit', async () => {
    const user = userEvent.setup();
    const writeText = vi.fn()
      .mockRejectedValueOnce(new DOMException('Denied', 'NotAllowedError'))
      .mockResolvedValueOnce(undefined);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    failLegacyCopy();
    const creation = deferred<{ id: string; url: string; expiresInSeconds: number }>();
    mockCreateShareAction
      .mockReturnValueOnce(creation.promise)
      .mockResolvedValueOnce({ id: 'new456xyz', url: 'https://example.test/share/new456xyz', expiresInSeconds: 60 });
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });

    renderShareButton(<ShareButton characterName="苏媚" version="v50" />);
    await user.click(screen.getByRole('button', { name: 'Share' }));
    const draft = screen.getByPlaceholderText('Message (optional)…');
    await user.type(draft, 'old message');
    await user.click(screen.getByRole('button', { name: 'Share to Discord and copy link' }));

    await user.type(draft, ' edited');
    expect(draft).toHaveValue('old message');

    creation.resolve({ id: 'old123xyz', url: 'https://example.test/share/old123xyz', expiresInSeconds: 60 });
    const manual = await screen.findByRole<HTMLTextAreaElement>('textbox', { name: 'Share link' });
    expect(manual.value).toBe('[苏媚 - Daoyuan WIKI](https://example.test/share/old123xyz)');
    expect(mockCreateShareAction).toHaveBeenLastCalledWith(expect.objectContaining({ message: 'old message' }));

    await waitFor(() => expect(screen.getByRole('button', { name: 'Share to Discord and copy link' })).toBeEnabled());
    await user.type(draft, ' edited');
    expect(draft).toHaveValue('old message edited');
    expect(screen.queryByRole('textbox', { name: 'Share link' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Share to Discord and copy link' }));

    expect(await screen.findByText('Link copied')).toBeInTheDocument();
    expect(mockCreateShareAction).toHaveBeenCalledTimes(2);
    expect(mockCreateShareAction).toHaveBeenLastCalledWith(expect.objectContaining({ message: 'old message edited' }));
    expect(writeText).toHaveBeenLastCalledWith('[苏媚 - Daoyuan WIKI](https://example.test/share/new456xyz)');
  });

  it('holds the message while copying so an unchanged failed share stays recoverable', async () => {
    const user = userEvent.setup();
    const copy = deferred<undefined>();
    const writeText = vi.fn()
      .mockReturnValueOnce(copy.promise)
      .mockResolvedValueOnce(undefined);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    failLegacyCopy();
    mockCreateShareAction.mockResolvedValue({
      id: 'old123xyz',
      url: 'https://example.test/share/old123xyz',
      expiresInSeconds: 60,
    });
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });

    renderShareButton(<ShareButton characterName="苏媚" version="v50" />);
    await user.click(screen.getByRole('button', { name: 'Share' }));
    const draft = screen.getByPlaceholderText('Message (optional)…');
    await user.type(draft, 'old message');
    await user.click(screen.getByRole('button', { name: 'Share to Discord and copy link' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledOnce());

    await user.type(draft, ' edited');
    expect(draft).toHaveValue('old message');

    copy.reject(new DOMException('Denied', 'NotAllowedError'));
    const manual = await screen.findByRole<HTMLTextAreaElement>('textbox', { name: 'Share link' });
    expect(manual.value).toBe('[苏媚 - Daoyuan WIKI](https://example.test/share/old123xyz)');

    await waitFor(() => expect(screen.getByRole('button', { name: 'Share to Discord and copy link' })).toBeEnabled());
    await user.click(screen.getByRole('button', { name: 'Share to Discord and copy link' }));

    expect(await screen.findByText('Link copied')).toBeInTheDocument();
    expect(mockCreateShareAction).toHaveBeenCalledOnce();
    expect(mockCreateShareAction).toHaveBeenCalledWith(expect.objectContaining({ message: 'old message' }));
    expect(writeText).toHaveBeenLastCalledWith('[苏媚 - Daoyuan WIKI](https://example.test/share/old123xyz)');
  });

  it('reports a creation failure without offering a link', async () => {
    const user = userEvent.setup();
    const writeText = vi.fn();
    mockCreateShareAction.mockRejectedValue(new Error('unavailable'));
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });

    renderShareButton(<ShareButton characterName="苏媚" version="v50" />);
    await user.click(screen.getByRole('button', { name: 'Share' }));
    await user.click(screen.getByRole('button', { name: 'Share to Discord and copy link' }));

    expect(await screen.findByText('Couldn’t create link. Try again later.')).toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: 'Share link' })).not.toBeInTheDocument();
    expect(writeText).not.toHaveBeenCalled();
  });

  it('focuses the dialog itself when sharing a selected passage, so the passage stays selected', async () => {
    const user = userEvent.setup();
    renderShareButton(<ShareButton characterName="苏媚" version="v50" fragment="一段设定" />);

    await user.click(screen.getByRole('button', { name: 'Share' }));
    expect(screen.getByRole('dialog', { name: /苏媚/ })).toHaveFocus();
  });

  it('owns keyboard focus while open and returns it to the trigger on Escape', async () => {
    const user = userEvent.setup();
    renderShareButton(<ShareButton characterName="苏媚" version="v50" />);
    const trigger = screen.getByRole('button', { name: 'Share' });

    await user.click(trigger);
    const dialog = screen.getByRole('dialog', { name: /苏媚/ });
    const draft = screen.getByPlaceholderText('Message (optional)…');
    expect(draft).toHaveFocus();

    for (let index = 0; index < 4; index += 1) {
      await user.tab();
      expect(dialog).toContainElement(document.activeElement as HTMLElement);
    }
    await user.tab({ shift: true });
    expect(dialog).toContainElement(document.activeElement as HTMLElement);

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog', { name: /苏媚/ })).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });
});
