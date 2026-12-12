/** @vitest-environment jsdom */

import { render, screen, within } from '@testing-library/react';
import { translate } from '@daoyuan/i18n/core';
import { describe, expect, it } from 'vitest';

import { workshopPackageTagLabel } from '@daoyuan/release-presentation/domain/package-tags';
import { releasePresentationMessages } from '@daoyuan/release-presentation/messages';

import { PackageTags } from './PackageTags';

const themesName = translate(releasePresentationMessages, 'en', 'theme_tags');

describe('PackageTags', () => {
  it('lists the controlled label of each tag', () => {
    render(<PackageTags tags={['story', 'visual']} />);

    const tags = within(screen.getByRole('list', { name: themesName }));
    expect(tags.getByText(workshopPackageTagLabel('story'))).toBeVisible();
    expect(tags.getByText(workshopPackageTagLabel('visual'))).toBeVisible();
  });

  it('omits the list when there are no tags', () => {
    render(<PackageTags tags={[]} />);

    expect(screen.queryByRole('list', { name: themesName })).not.toBeInTheDocument();
  });
});
