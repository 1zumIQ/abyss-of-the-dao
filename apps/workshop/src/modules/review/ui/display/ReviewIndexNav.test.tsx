/** @vitest-environment jsdom */

import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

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

  it('triggers onSelectSection when clicking on section navigation chips', () => {
    const onSelectSection = vi.fn();
    render(
      <ReviewIndexNav
        diffCount={1}
        onSelectSection={onSelectSection}
        summary={summary}
        validationCount={0}
      />,
    );

    fireEvent.click(screen.getByRole('link', { name: /条目/u }));
    expect(onSelectSection).toHaveBeenCalledWith({ kind: 'entries', offset: 0 });

    fireEvent.click(screen.getByRole('link', { name: /README/u }));
    expect(onSelectSection).toHaveBeenCalledWith({ kind: 'readme' });

    fireEvent.click(screen.getByRole('link', { name: /图片资源/u }));
    expect(onSelectSection).toHaveBeenCalledWith({ kind: 'assets', offset: 0 });
  });
});
