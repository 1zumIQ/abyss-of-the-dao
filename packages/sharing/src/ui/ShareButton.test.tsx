import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { ShareButton } from './ShareButton';
import { lockModalPageScroll } from '@daoyuan/modal/frame/page-scroll-lock';
import { ToastProvider, useToast } from '@daoyuan/ui/toast';
import { SharingClientProvider } from '@daoyuan/sharing/client';
import { SHARE_FRAGMENT_MAX_LENGTH } from '@daoyuan/sharing/domain';
import { translate, type MessageParameters } from '@daoyuan/i18n/core';
import { messages } from './messages';

const t = (key: keyof typeof messages.en, parameters?: MessageParameters) =>
  translate(messages, 'en', key, parameters);

const mockCreateShareAction = vi.fn();
const reportFailure = vi.fn();

const SU_MEI = {
  target: { kind: 'character', name: '苏媚', version: 'v50' },
  title: '苏媚',
  path: '/v50/characters/苏媚',
} as const;

function SharingTestProvider({ children, writesWorkshopShares }: { children: React.ReactNode; writesWorkshopShares: boolean }) {
  const { showToast } = useToast();
  return (
    <SharingClientProvider
      dependencies={{
        createShare: mockCreateShareAction,
        writesWorkshopShares,
        formatLinkTitle: (title) => `${title} - Daoyuan WIKI`,
        reportFailure,
        showToast,
      }}
    >
      {children}
    </SharingClientProvider>
  );
}

function renderShareButton(node: React.ReactNode, { writesWorkshopShares = true } = {}) {
  return render(
    <ToastProvider>
      <SharingTestProvider writesWorkshopShares={writesWorkshopShares}>{node}</SharingTestProvider>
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
    reportFailure.mockReset();
    vi.restoreAllMocks();
    Reflect.deleteProperty(document, 'execCommand');
  });

  it('creates a server-side short link and copies a markdown link containing the returned URL', async () => {
    const user = userEvent.setup();
    const writeText = vi.fn().mockResolvedValue(undefined);
    mockCreateShareAction.mockResolvedValue({
      url: 'https://example.test/share/abc123xyz',
    });

    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });

    renderShareButton(<ShareButton {...SU_MEI} target={{ ...SU_MEI.target, portrait: 'female' }} />);

    await user.click(screen.getByRole('button', { name: t('share') }));
    await user.type(screen.getByPlaceholderText(t('optionalShareMessage')), '秘密内容');
    const copyButton = screen.getByRole('button', { name: t('shareToDiscord') });
    expect(copyButton).toHaveAttribute('title', t('shareToDiscord'));
    await user.click(copyButton);

    await waitFor(() => expect(writeText).toHaveBeenCalledWith('[苏媚 - Daoyuan WIKI](https://example.test/share/abc123xyz)'));
    expect(screen.getByText(t('shareLinkCopied'))).toBeInTheDocument();
    expect(mockCreateShareAction).toHaveBeenCalledWith({
      kind: 'character',
      name: '苏媚',
      version: 'v50',
      portrait: 'female',
      message: '秘密内容',
    });
    expect(writeText.mock.calls[0][0]).not.toContain('秘密内容');
  });

  it.each([
    ['a character', SU_MEI, true],
    ['a package where Workshop shares are not written yet', {
      target: { kind: 'package', packageId: 'dlc:daoyuan.snow' },
      title: 'Snow',
      path: '/workshop/packages/dlc:daoyuan.snow',
    } as const, false],
  ])('copies the page address of %s without creating a share', async (_case, subject, writesWorkshopShares) => {
    const user = userEvent.setup();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });

    renderShareButton(<ShareButton {...subject} />, { writesWorkshopShares });
    await user.click(screen.getByRole('button', { name: t('share') }));
    expect(screen.queryAllByPlaceholderText(t('optionalShareMessage'))).toHaveLength(writesWorkshopShares ? 1 : 0);
    await user.click(screen.getByRole('button', { name: t('shareToDiscord') }));

    const address = new URL(subject.path, window.location.origin);
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(`[${subject.title} - Daoyuan WIKI](${address})`));
    expect(mockCreateShareAction).not.toHaveBeenCalled();
  });

  it('creates a fragment share link with the selected setting text', async () => {
    const user = userEvent.setup();
    const writeText = vi.fn().mockResolvedValue(undefined);
    mockCreateShareAction.mockResolvedValue({
      url: 'https://example.test/share/frag123xyz',
    });

    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });

    renderShareButton(
      <ShareButton
        target={{ kind: 'character', name: '林若悠', version: 'v49', fragment: '## 角色信息\n- 功法/能力：空明幻体' }}
        title="林若悠"
        path="/v49/characters/林若悠"
        triggerLabel="Share selected lore"
        dialogTitle="Share a lore excerpt from 林若悠"
      />
    );

    await user.click(screen.getByRole('button', { name: t('shareCharacter', { p0: 'selected lore' }) }));
    expect(screen.getByLabelText(t('selectedLoreExcerpt'))).toHaveTextContent('功法/能力：空明幻体');
    await user.type(screen.getByPlaceholderText(t('optionalShareMessage')), '这段很关键');
    await user.click(screen.getByRole('button', { name: t('shareToDiscord') }));

    await waitFor(() => expect(writeText).toHaveBeenCalledWith(`[${t('characterLoreExcerpt', { p0: '林若悠' })} - Daoyuan WIKI](https://example.test/share/frag123xyz)`));
    expect(mockCreateShareAction).toHaveBeenCalledWith({
      kind: 'character',
      name: '林若悠',
      version: 'v49',
      message: '这段很关键',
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
      url: 'https://example.test/share/abc123xyz',
    });
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });

    renderShareButton(<ShareButton {...SU_MEI} />);
    await user.click(screen.getByRole('button', { name: t('share') }));
    await user.type(screen.getByPlaceholderText(t('optionalShareMessage')), '看');
    await user.click(screen.getByRole('button', { name: t('shareToDiscord') }));

    const manual = await screen.findByRole<HTMLTextAreaElement>('textbox', { name: t('shareLink') });
    expect(manual.value).toBe('[苏媚 - Daoyuan WIKI](https://example.test/share/abc123xyz)');
    expect(screen.getByRole('status')).toHaveTextContent(t('shareLinkCopyFailed'));
    expect(screen.queryByText(t('shareCreationFailedRetry'))).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: t('shareToDiscord') }));

    expect(await screen.findByText(t('shareLinkCopied'))).toBeInTheDocument();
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
    const creation = deferred<{ url: string }>();
    mockCreateShareAction
      .mockReturnValueOnce(creation.promise)
      .mockResolvedValueOnce({ url: 'https://example.test/share/new456xyz' });
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });

    renderShareButton(<ShareButton {...SU_MEI} />);
    await user.click(screen.getByRole('button', { name: t('share') }));
    const draft = screen.getByPlaceholderText(t('optionalShareMessage'));
    await user.type(draft, 'old message');
    await user.click(screen.getByRole('button', { name: t('shareToDiscord') }));

    await user.type(draft, ' edited');
    expect(draft).toHaveValue('old message');

    creation.resolve({ url: 'https://example.test/share/old123xyz' });
    const manual = await screen.findByRole<HTMLTextAreaElement>('textbox', { name: t('shareLink') });
    expect(manual.value).toBe('[苏媚 - Daoyuan WIKI](https://example.test/share/old123xyz)');
    expect(mockCreateShareAction).toHaveBeenLastCalledWith(expect.objectContaining({ message: 'old message' }));

    await waitFor(() => expect(screen.getByRole('button', { name: t('shareToDiscord') })).toBeEnabled());
    await user.type(draft, ' edited');
    expect(draft).toHaveValue('old message edited');
    expect(screen.queryByRole('textbox', { name: t('shareLink') })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: t('shareToDiscord') }));

    expect(await screen.findByText(t('shareLinkCopied'))).toBeInTheDocument();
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
      url: 'https://example.test/share/old123xyz',
    });
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });

    renderShareButton(<ShareButton {...SU_MEI} />);
    await user.click(screen.getByRole('button', { name: t('share') }));
    const draft = screen.getByPlaceholderText(t('optionalShareMessage'));
    await user.type(draft, 'old message');
    await user.click(screen.getByRole('button', { name: t('shareToDiscord') }));
    await waitFor(() => expect(writeText).toHaveBeenCalledOnce());

    await user.type(draft, ' edited');
    expect(draft).toHaveValue('old message');

    copy.reject(new DOMException('Denied', 'NotAllowedError'));
    const manual = await screen.findByRole<HTMLTextAreaElement>('textbox', { name: t('shareLink') });
    expect(manual.value).toBe('[苏媚 - Daoyuan WIKI](https://example.test/share/old123xyz)');

    await waitFor(() => expect(screen.getByRole('button', { name: t('shareToDiscord') })).toBeEnabled());
    await user.click(screen.getByRole('button', { name: t('shareToDiscord') }));

    expect(await screen.findByText(t('shareLinkCopied'))).toBeInTheDocument();
    expect(mockCreateShareAction).toHaveBeenCalledOnce();
    expect(mockCreateShareAction).toHaveBeenCalledWith(expect.objectContaining({ message: 'old message' }));
    expect(writeText).toHaveBeenLastCalledWith('[苏媚 - Daoyuan WIKI](https://example.test/share/old123xyz)');
  });

  it('reports a creation failure without offering a link', async () => {
    const user = userEvent.setup();
    const writeText = vi.fn();
    const failure = new Error('unavailable');
    mockCreateShareAction.mockRejectedValue(failure);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });

    renderShareButton(<ShareButton {...SU_MEI} />);
    await user.click(screen.getByRole('button', { name: t('share') }));
    await user.type(screen.getByPlaceholderText(t('optionalShareMessage')), '看');
    await user.click(screen.getByRole('button', { name: t('shareToDiscord') }));

    expect(await screen.findByText(t('shareCreationFailedRetry'))).toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: t('shareLink') })).not.toBeInTheDocument();
    expect(writeText).not.toHaveBeenCalled();
    expect(reportFailure).toHaveBeenCalledExactlyOnceWith(failure);
  });

  it('previews a long passage exactly as it will be stored', async () => {
    const user = userEvent.setup();
    const passage = `${'长'.repeat(SHARE_FRAGMENT_MAX_LENGTH - 1)}😀尾`;
    renderShareButton(<ShareButton {...SU_MEI} target={{ ...SU_MEI.target, fragment: passage }} />);

    await user.click(screen.getByRole('button', { name: t('share') }));
    expect(screen.getByLabelText(t('selectedLoreExcerpt')).textContent).toBe('长'.repeat(SHARE_FRAGMENT_MAX_LENGTH - 1));
  });

  it('focuses the dialog itself when sharing a selected passage, so the passage stays selected', async () => {
    const user = userEvent.setup();
    renderShareButton(<ShareButton {...SU_MEI} target={{ ...SU_MEI.target, fragment: '一段设定' }} />);

    await user.click(screen.getByRole('button', { name: t('share') }));
    expect(screen.getByRole('dialog', { name: /苏媚/ })).toHaveFocus();
  });

  it('holds the page still while open, also inside a frame that already does', async () => {
    const user = userEvent.setup();
    const releaseFrame = lockModalPageScroll();
    renderShareButton(<ShareButton {...SU_MEI} />);

    await user.click(screen.getByRole('button', { name: t('share') }));
    expect(document.body.style.overflow).toBe('clip');
    await user.keyboard('{Escape}');
    expect(document.body.style.overflow).toBe('clip');

    releaseFrame();
    await waitFor(() => expect(document.body.style.overflow).toBe(''));
  });

  it('owns keyboard focus while open and returns it to the trigger on Escape', async () => {
    const user = userEvent.setup();
    renderShareButton(<ShareButton {...SU_MEI} />);
    const trigger = screen.getByRole('button', { name: t('share') });

    await user.click(trigger);
    const dialog = screen.getByRole('dialog', { name: /苏媚/ });
    const draft = screen.getByPlaceholderText(t('optionalShareMessage'));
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
