/** @vitest-environment jsdom */

import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { HelpHint } from '@daoyuan/ui/help-hint';
import { useRef, useState, type ReactNode } from 'react';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { translate } from '@daoyuan/i18n/core';
import { uiMessages } from '@daoyuan/ui/messages';

import { messages } from './messages';
import { ReviewWorkspace, ReviewWorkspaceButton } from './review-workspace';

const workspaceName = translate(messages, 'en', 'reviewworkspace.reviewWorkspace');
const closeName = translate(messages, 'en', 'reviewworkspace.closeReviewWorkspace');

function WorkspaceHarness({ analysis }: Readonly<{ analysis?: ReactNode }>) {
  const [open, setOpen] = useState(false);
  const returnFocusRef = useRef<HTMLElement | null>(null);
  return (
    <>
      <ReviewWorkspaceButton onOpen={() => { setOpen(true); }} open={open} />
      <ReviewWorkspace
        analysis={analysis}
        checks={<section id="review-section-relations">Dependency checks</section>}
        decision={<section id="review-section-decision">Decision controls</section>}
        onOpen={() => {}}
        onOpenChange={setOpen}
        open={open}
        returnFocusRef={returnFocusRef}
        targetId="review-section-decision"
      >
        <p>Submission content</p>
      </ReviewWorkspace>
    </>
  );
}

describe('ReviewWorkspace', () => {
  beforeAll(() => {
    // Radix tooltips measure their anchor, which needs ResizeObserver in jsdom.
    vi.stubGlobal('ResizeObserver', class {
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    });
  });

  afterAll(() => vi.unstubAllGlobals());

  it('keeps the analysis in the workspace focus scope, between its checks and decision', () => {
    render(<WorkspaceHarness analysis={<button type="button">Copy snippet</button>} />);
    expect(screen.queryByRole('button', { name: 'Copy snippet' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: workspaceName }));
    const dialog = screen.getByRole('dialog', { name: workspaceName });
    const analysis = within(dialog).getByRole('button', { name: 'Copy snippet' });
    expect(within(dialog).getByText('Dependency checks').compareDocumentPosition(analysis)
      & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(analysis.compareDocumentPosition(within(dialog).getByText('Decision controls'))
      & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('closes the workspace from its close button', async () => {
    render(<WorkspaceHarness />);
    fireEvent.click(screen.getByRole('button', { name: workspaceName }));
    expect(within(screen.getByRole('dialog', { name: workspaceName })).getByText('Decision controls')).toBeVisible();

    fireEvent.click(screen.getByRole('button', { name: closeName }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: workspaceName })).not.toBeInTheDocument();
    });
  });

  it('closes on Escape and returns focus to its opener', async () => {
    render(<WorkspaceHarness />);
    const trigger = screen.getByRole('button', { name: workspaceName });
    fireEvent.click(trigger);
    expect(screen.getByRole('dialog', { name: workspaceName })).toBeVisible();

    fireEvent.keyDown(document, { key: 'Escape' });

    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: workspaceName })).not.toBeInTheDocument();
    });
    await waitFor(() => { expect(trigger).toHaveFocus(); });
  });

  it('dismisses an open help tooltip before the workspace on Escape', async () => {
    render(
      <WorkspaceHarness
        analysis={<HelpHint label="Remote code loading">Network access is required.</HelpHint>}
      />,
    );
    const opener = screen.getByRole('button', { name: workspaceName });
    fireEvent.click(opener);
    const dialog = screen.getByRole('dialog', { name: workspaceName });
    // The drawer queues its initial focus, which must settle before the help
    // trigger can own focus without being interrupted.
    await waitFor(() => { expect(dialog).toHaveFocus(); });
    const help = within(dialog).getByRole('button', { name: translate(uiMessages, 'en', 'viewHelpFor', { label: 'Remote code loading' }) });

    act(() => {
      help.focus();
    });
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Network access is required.');

    fireEvent.keyDown(help, { key: 'Escape' });

    await waitFor(() => {
      expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
    });
    expect(screen.getByRole('dialog', { name: workspaceName })).toBeInTheDocument();
    expect(help).toHaveFocus();

    fireEvent.keyDown(help, { key: 'Escape' });
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: workspaceName }))
        .not.toBeInTheDocument();
    });
    await waitFor(() => { expect(opener).toHaveFocus(); });
  });
});
