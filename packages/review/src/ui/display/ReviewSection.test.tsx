/** @vitest-environment jsdom */

import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { ReviewSection } from './ReviewSection';

describe('ReviewSection', () => {
  it('provides one labelled region for section actions and content', () => {
    render(
      <ReviewSection
        actions={<span>Current</span>}
        anchorId="review-section-assets"
        count={3}
        title="Image asset"
      >
        <p>Gallery content</p>
      </ReviewSection>,
    );

    const section = screen.getByRole('region', { name: 'Image asset' });
    expect(section).toHaveTextContent('Gallery content');
    expect(section).toHaveTextContent('Current');
    expect(section).toHaveTextContent('3 items');
    expect(screen.getByRole('heading', { name: 'Image asset' })).toBeInTheDocument();
  });
});
