/** @vitest-environment jsdom */

import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { Badge } from './badge';

describe('Badge', () => {
  it('renders its label without forwarding the size prop to the DOM', () => {
    render(<Badge size="md">Awaiting review</Badge>);

    const badge = screen.getByText('Awaiting review');
    expect(badge.getAttribute('size')).toBeNull();
  });
});
