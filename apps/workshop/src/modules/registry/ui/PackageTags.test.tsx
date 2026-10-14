/** @vitest-environment jsdom */

import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { PackageTags } from './PackageTags';

describe('PackageTags', () => {
  it('shows controlled labels and omits an empty container', () => {
    const view = render(<PackageTags tags={['story', 'visual']} />);

    expect(screen.getByRole('list', { name: "Theme tags" })).toHaveTextContent("StoryVisual");

    view.rerender(<PackageTags tags={[]} />);
    expect(screen.queryByRole('list', { name: "Theme tags" })).not.toBeInTheDocument();
  });
});
