/** @vitest-environment jsdom */

import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { PackageDownloadCount } from './PackageDownloadCount';

describe('PackageDownloadCount', () => {
  it('presents a compact icon metric with the exact count as its accessible name', () => {
    render(<PackageDownloadCount count={12_345} />);

    const metric = screen.getByLabelText("Downloads: 12,345");
    expect(metric).toHaveTextContent("12.3K");
  });

  it('keeps the metric footprint when the count is unavailable', () => {
    render(<PackageDownloadCount count={null} />);

    expect(screen.getByLabelText("Download count unavailable")).toHaveTextContent('—');
  });
});
