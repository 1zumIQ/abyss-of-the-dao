/** @vitest-environment jsdom */

import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { Badge } from './badge';

describe('Badge', () => {
  it('applies the selected size without forwarding it to the DOM', () => {
    render(<Badge size="md">Awaiting review</Badge>);

    const badge = screen.getByText('Awaiting review');
    expect([...badge.classList]).toEqual(expect.arrayContaining([
      'h-6',
      'px-2.5',
      'py-0',
      '[text-box:trim-both_cap_alphabetic]',
    ]));
    expect(badge.getAttribute('size')).toBeNull();
  });

  it('keeps the compact size as the default', () => {
    render(<Badge>v5.2.2</Badge>);

    const badge = screen.getByText('v5.2.2');
    expect([...badge.classList]).toEqual(expect.arrayContaining(['h-5', 'px-2']));
    expect(badge.classList.contains('h-6')).toBe(false);
  });
});
