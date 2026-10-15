/** @vitest-environment jsdom */

import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { PackageTags } from './PackageTags';

describe('PackageTags', () => {
  it('shows controlled labels and omits an empty container', () => {
    const view = render(<PackageTags tags={['story', 'visual']} />);

    const tags = within(screen.getByRole('list', { name: "Theme tags" }));
    expect(tags.getByText('Story')).toBeVisible();
    expect(tags.getByText('Visuals')).toBeVisible();

    view.rerender(<PackageTags tags={[]} />);
    expect(screen.queryByRole('list', { name: "Theme tags" })).not.toBeInTheDocument();
  });
});
