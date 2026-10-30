/** @vitest-environment jsdom */

import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useRef, useState, type ReactNode } from 'react';
import { describe, expect, it } from 'vitest';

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
});
