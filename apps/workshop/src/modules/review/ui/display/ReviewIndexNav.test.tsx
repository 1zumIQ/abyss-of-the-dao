/** @vitest-environment jsdom */

import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { ReviewIndexNav } from './ReviewIndexNav';

describe('ReviewIndexNav', () => {
  const summary = {
    dependencyCount: 1,
    conflictCount: 0,
    entryCount: 12,
    styleCount: 2,
    assetCount: 4,
    hasReadme: true,
    openingPresetCount: 1,
  };

  it('links each available section to its anchor and associates its item count', () => {
    render(
      <ReviewIndexNav
        diffCount={3}
        summary={summary}
        validationCount={0}
      />,
    );

    for (const [name, section, count] of [
      [/validation/i, 'validation', 0],
      [/diff/i, 'diff', 3],
      [/entry/i, 'entries', 12],
      [/image/i, 'assets', 4],
      [/style/i, 'styles', 2],
      [/preset/i, 'presets', 1],
    ] as const) {
      const link = screen.getByRole('link', { name });
      expect(link).toHaveAttribute('href', `#review-section-${section}`);
      expect(within(link).getByText(String(count), { exact: true })).toBeVisible();
    }
    expect(screen.getByRole('link', { name: /README/u }))
      .toHaveAttribute('href', '#review-section-readme');
    expect(screen.getByRole('link', { name: /decision/i }))
      .toHaveAttribute('href', '#review-section-decision');
  });

  it('omits sections the submission does not contain', () => {
    render(
      <ReviewIndexNav
        diffCount={0}
        summary={{ ...summary, hasReadme: false, assetCount: 0, styleCount: 0, openingPresetCount: 0 }}
        validationCount={0}
      />,
    );

    expect(screen.queryByText('README')).not.toBeInTheDocument();
    expect(screen.queryByText("Image asset")).not.toBeInTheDocument();
    expect(screen.queryByText("Style")).not.toBeInTheDocument();
    expect(screen.queryByText("Opening presets")).not.toBeInTheDocument();
  });
});
