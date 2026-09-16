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

    expect(screen.getByText('校验报告')).toBeInTheDocument();
    expect(screen.getByText('0')).toBeInTheDocument();
    expect(screen.getByText('变更差异')).toBeInTheDocument();
    expect(screen.getByText('3')).toBeInTheDocument();
    expect(screen.getByText('条目')).toBeInTheDocument();
    expect(screen.getByText('12')).toBeInTheDocument();
    expect(screen.getByText('README')).toBeInTheDocument();
    expect(screen.getByText('图片资源')).toBeInTheDocument();
    expect(screen.getByText('4')).toBeInTheDocument();
    expect(screen.getByText('样式')).toBeInTheDocument();
    expect(screen.getByText('2')).toBeInTheDocument();
    expect(screen.getByText('开局预设')).toBeInTheDocument();
    expect(screen.getByText('1')).toBeInTheDocument();
    expect(screen.getByText('审核决定')).toBeInTheDocument();
  });

  it('links every chip to its flat section anchor', () => {
    render(
      <ReviewIndexNav
        diffCount={1}
        summary={summary}
        validationCount={0}
      />,
    );

    expect(screen.getByRole('link', { name: /条目/u })).toHaveAttribute(
      'href',
      '#review-section-entries',
    );
    expect(screen.getByRole('link', { name: /README/u })).toHaveAttribute(
      'href',
      '#review-section-readme',
    );
    expect(screen.getByRole('link', { name: /图片资源/u })).toHaveAttribute(
      'href',
      '#review-section-assets',
    );
    expect(screen.getByRole('link', { name: /审核决定/u })).toHaveAttribute(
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
    expect(screen.queryByText('图片资源')).not.toBeInTheDocument();
    expect(screen.queryByText('样式')).not.toBeInTheDocument();
    expect(screen.queryByText('开局预设')).not.toBeInTheDocument();
  });
});
