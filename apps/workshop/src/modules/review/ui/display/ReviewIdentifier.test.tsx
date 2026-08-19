/** @vitest-environment jsdom */

import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { ReviewIdentifier } from './ReviewIdentifier';

describe('ReviewIdentifier', () => {
  it('exposes the full value as text and tooltip despite single-line clamping', () => {
    const value = 'mod:pub_v1_0c5522ff738afa3499f16d8a1daafe79.zhijiang';
    render(<ReviewIdentifier value={value} />);

    expect(screen.getByText(value)).toBeInTheDocument();
    expect(screen.getByTitle(value)).toBeInTheDocument();
  });
});
