/** @vitest-environment jsdom */

import { render, screen } from '@testing-library/react';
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

  it('renders index chips with icons, labels, and item counts', () => {
    render(
      <ReviewIndexNav
        diffCount={3}
        summary={summary}
        validationCount={0}
      />,
    );

    expect(screen.getByText("Validation report")).toBeInTheDocument();
    expect(screen.getByText('0')).toBeInTheDocument();
    expect(screen.getByText("Change diff")).toBeInTheDocument();
    expect(screen.getByText('3')).toBeInTheDocument();
    expect(screen.getByText("Entry")).toBeInTheDocument();
    expect(screen.getByText('12')).toBeInTheDocument();
    expect(screen.getByText('README')).toBeInTheDocument();
    expect(screen.getByText("Image asset")).toBeInTheDocument();
    expect(screen.getByText('4')).toBeInTheDocument();
    expect(screen.getByText("Style")).toBeInTheDocument();
    expect(screen.getByText('2')).toBeInTheDocument();
    expect(screen.getByText("Opening presets")).toBeInTheDocument();
    expect(screen.getByText('1')).toBeInTheDocument();
    expect(screen.getByText("Review decision")).toBeInTheDocument();
  });

  it('links every chip to its flat section anchor', () => {
    render(
      <ReviewIndexNav
        diffCount={1}
        summary={summary}
        validationCount={0}
      />,
    );

    expect(screen.getByRole('link', { name: /Entry/ui })).toHaveAttribute(
      'href',
      '#review-section-entries',
    );
    expect(screen.getByRole('link', { name: /README/u })).toHaveAttribute(
      'href',
      '#review-section-readme',
    );
    expect(screen.getByRole('link', { name: /Image asset/ui })).toHaveAttribute(
      'href',
      '#review-section-assets',
    );
    expect(screen.getByRole('link', { name: /Review decision/ui })).toHaveAttribute(
      'href',
      '#review-section-decision',
    );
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
