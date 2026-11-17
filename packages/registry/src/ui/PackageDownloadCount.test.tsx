/** @vitest-environment jsdom */

import { render, screen } from '@testing-library/react';
import { translate, type MessageParameters } from '@daoyuan/i18n/core';
import { describe, expect, it } from 'vitest';

import { registryMessages } from '@daoyuan/registry/messages';

import { PackageDownloadCount } from './PackageDownloadCount';

const t = (key: keyof typeof registryMessages.en, parameters?: MessageParameters) =>
  translate(registryMessages, 'en', key, parameters);

describe('PackageDownloadCount', () => {
  // The visible digits are the behaviour here: compact on headers, every digit with group separators on cards.
  it.each([
    ['compact', undefined, '12.3K'],
    ['full', 'full', '12,345'],
  ] as const)('shows the %s count with the exact count as its accessible name', (_format, format, shown) => {
    render(<PackageDownloadCount count={12_345} format={format} />);

    expect(screen.getByLabelText(t('downloads_value', { value1: '12,345' }))).toHaveTextContent(shown);
  });

  it('keeps the metric footprint when the count is unavailable', () => {
    render(<PackageDownloadCount count={null} />);

    expect(screen.getByLabelText(t('download_count_unavailable'))).toHaveTextContent('—');
  });
});
