/** @vitest-environment jsdom */

import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { Badge } from './badge';

describe('Badge', () => {
  // Stylesheets select badges by data-slot="badge" (the mobile shell's menu
  // trigger counter); the slot attribute is the design-system contract.
  it('marks itself as a badge for stylesheets that select it', () => {
    render(<Badge size="md">Awaiting review</Badge>);

    expect(screen.getByText('Awaiting review')).toHaveAttribute('data-slot', 'badge');
  });

  it('renders as its child when asked, so a link badge stays a link', () => {
    render(<Badge asChild variant="outline"><a href="/workshop/review">Awaiting review</a></Badge>);

    const link = screen.getByRole('link', { name: 'Awaiting review' });
    expect(link).toHaveAttribute('href', '/workshop/review');
    expect(link).toHaveAttribute('data-slot', 'badge');
  });
});
