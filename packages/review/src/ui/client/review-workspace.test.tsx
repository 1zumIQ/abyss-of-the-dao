/** @vitest-environment jsdom */

import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { HelpHint } from '@daoyuan/ui/help-hint';
import { useRef, useState, type ReactNode } from 'react';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { ReviewWorkspace } from './review-workspace';

function WorkspaceHarness({ analysis }: Readonly<{ analysis?: ReactNode }>) {
  const [open, setOpen] = useState(false);
  const returnFocusRef = useRef<HTMLElement | null>(null);
  return (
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

    fireEvent.click(screen.getByRole('button', { name: 'Review workspace' }));
    const dialog = screen.getByRole('dialog', { name: 'Review workspace' });
    const analysis = within(dialog).getByRole('button', { name: 'Copy snippet' });
    expect(within(dialog).getByText('Dependency checks').compareDocumentPosition(analysis)
      & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(analysis.compareDocumentPosition(within(dialog).getByText('Decision controls'))
      & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('opens a labelled right-side workspace and supports close and Escape dismissal', async () => {
    render(<WorkspaceHarness />);
    const trigger = screen.getByRole('button', { name: 'Review workspace' });

    fireEvent.click(trigger);
    const dialog = screen.getByRole('dialog', { name: 'Review workspace' });
    expect(within(dialog).getByText('Decision controls')).toBeInTheDocument();
    expect(within(dialog).getByText('Dependency checks')).toBeInTheDocument();
    expect(within(dialog).getByText('Dependency checks').compareDocumentPosition(
      within(dialog).getByText('Decision controls'),
    ) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Close review workspace' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Review workspace' }))
        .not.toBeInTheDocument();
    });

    fireEvent.click(trigger);
    expect(screen.getByRole('dialog', { name: 'Review workspace' })).toBeInTheDocument();
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Review workspace' }))
        .not.toBeInTheDocument();
    });
    await waitFor(() => { expect(trigger).toHaveFocus(); });
  });

  it('dismisses an open help tooltip before the workspace on Escape', async () => {
    render(
      <WorkspaceHarness
        analysis={<HelpHint label="Remote code loading">Network access is required.</HelpHint>}
      />,
    );
    const opener = screen.getByRole('button', { name: 'Review workspace' });
    fireEvent.click(opener);
    const dialog = screen.getByRole('dialog', { name: 'Review workspace' });
    // The drawer queues its initial focus, which must settle before the help
    // trigger can own focus without being interrupted.
    await waitFor(() => { expect(dialog).toHaveFocus(); });
    const help = within(dialog).getByRole('button', { name: 'View help for Remote code loading' });

    act(() => {
      help.focus();
    });
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Network access is required.');
    expect(help).toHaveFocus();

    fireEvent.keyDown(help, { key: 'Escape' });

    await waitFor(() => {
      expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
    });
    expect(screen.getByRole('dialog', { name: 'Review workspace' })).toBeInTheDocument();
    expect(help).toHaveFocus();

    fireEvent.keyDown(help, { key: 'Escape' });
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Review workspace' }))
        .not.toBeInTheDocument();
    });
    await waitFor(() => { expect(opener).toHaveFocus(); });
  });
});
