/** @vitest-environment jsdom */

import { translate } from '@daoyuan/i18n/core';
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { IndexNav } from './IndexNav';
import { messages } from './messages';

type MessageKey = keyof typeof messages.en;
const t = (key: MessageKey) => translate(messages, 'en', key);

const summary = {
  dependencyCount: 1,
  conflictCount: 0,
  entryCount: 12,
  styleCount: 2,
  assetCount: 4,
  hasReadme: true,
  openingPresetCount: 1,
};

const index = () => screen.getByRole('navigation', { name: t('reviewindexnav.reviewSectionsAndContent') });
const sectionLink = (label: string) => within(index()).queryByRole('link', { name: new RegExp(`${label}$`, 'u') });

describe('IndexNav', () => {
  it.each([
    { label: 'reviewindexnav.validationReport', section: 'validation', count: 0 },
    { label: 'reviewindexnav.changeDiff', section: 'diff', count: 3 },
    { label: 'reviewdiffsummary.entry', section: 'entries', count: 12 },
    { label: 'reviewindexnav.imageAsset', section: 'assets', count: 4 },
    { label: 'reviewindexnav.style', section: 'styles', count: 2 },
    { label: 'reviewindexnav.openingPresets', section: 'presets', count: 1 },
  ] satisfies { label: MessageKey; section: string; count: number }[])(
    'links $section to its anchor with its item count',
    ({ label, section, count }) => {
      render(<IndexNav diffCount={3} summary={summary} validationCount={0} />);

      const link = sectionLink(t(label))!;
      expect(link).toHaveAttribute('href', `#review-section-${section}`);
      expect(within(link).getByText(String(count), { exact: true })).toBeVisible();
    },
  );

  it('links the README without a count, and no section beyond the content (no decision link)', () => {
    render(<IndexNav diffCount={3} summary={summary} validationCount={0} />);

    expect(sectionLink('README')).toHaveAttribute('href', '#review-section-readme');
    expect(within(index()).getAllByRole('link')).toHaveLength(7);
  });

  it('omits sections the submission does not contain', () => {
    render(
      <IndexNav
        diffCount={0}
        summary={{ ...summary, hasReadme: false, assetCount: 0, styleCount: 0, openingPresetCount: 0 }}
        validationCount={0}
      />,
    );

    for (const label of ['README', t('reviewindexnav.imageAsset'), t('reviewindexnav.style'), t('reviewindexnav.openingPresets')]) {
      expect(sectionLink(label)).not.toBeInTheDocument();
    }
    expect(within(index()).getAllByRole('link')).toHaveLength(3);
  });
});
