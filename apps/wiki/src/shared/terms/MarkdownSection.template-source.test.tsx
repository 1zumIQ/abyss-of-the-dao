import { translate } from '@daoyuan/i18n/core';
import { uiMessages } from '@daoyuan/ui/messages';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { SearchHighlightProvider } from '@/shared/search/SearchHighlight';
import { MarkdownSection } from './MarkdownSection';

const read = translate(uiMessages, 'en', 'readContent');
const source = translate(uiMessages, 'en', 'sourceContent');
const TEMPLATE = '<% const open = true; %>\n\nLin guards the gate.';
const props = {
  sourceKind: 'workshop' as const,
  value: TEMPLATE,
  excludeNames: [],
  characterLinks: [{ terms: ['Lin'], href: '/vws/characters/lin' }],
};

describe('a Workshop body with template code', () => {
  it('opens for reading, with its term links and search highlights, and switches to its source and back', () => {
    render(<SearchHighlightProvider query="gate"><MarkdownSection {...props} /></SearchHighlightProvider>);
    expect(screen.getByRole('button', { name: read })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('link', { name: 'Lin' })).toBeInTheDocument();
    expect(screen.getByRole('mark')).toHaveTextContent('gate');

    fireEvent.click(screen.getByRole('button', { name: source }));
    expect(screen.queryByRole('link', { name: 'Lin' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: read }));
    expect(screen.getByRole('link', { name: 'Lin' })).toBeInTheDocument();
  });

  it('gives up the selected passage when it shows its source', () => {
    const onFragmentSelectionChange = vi.fn();
    render(<MarkdownSection {...props} onFragmentSelectionChange={onFragmentSelectionChange} />);
    onFragmentSelectionChange.mockClear();
    fireEvent.click(screen.getByRole('button', { name: source }));
    expect(onFragmentSelectionChange).toHaveBeenLastCalledWith(null);
  });

  it.each([
    ['a Workshop body without template code', { ...props, value: 'Lin guards the gate.' }],
    ['a builtin body', { ...props, sourceKind: 'builtin' as const }],
  ])('has no switch for %s', (_, plain) => {
    render(<MarkdownSection {...plain} />);
    expect(screen.queryByRole('button', { name: source })).not.toBeInTheDocument();
  });
});
