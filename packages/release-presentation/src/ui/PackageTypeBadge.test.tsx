/** @vitest-environment jsdom */

import { render, screen } from '@testing-library/react';
import { translate } from '@daoyuan/i18n/core';
import { describe, expect, it } from 'vitest';

import { releasePresentationMessages } from '@daoyuan/release-presentation/messages';

import { PackageTypeBadge } from './PackageTypeBadge';

describe('PackageTypeBadge', () => {
  it.each([
    ['mod', 'short', 'community_mod'],
    ['dlc', 'short', 'official_dlc'],
    ['mod', 'long', 'community_mod_long'],
    ['dlc', 'long', 'official_dlc_long'],
  ] as const)('names a %s with its %s label', (type, label, key) => {
    render(<PackageTypeBadge label={label} type={type} />);

    expect(screen.getByText(translate(releasePresentationMessages, 'en', key))).toBeVisible();
  });

  it('uses the short label by default, as on covers', () => {
    render(<PackageTypeBadge type="mod" />);

    expect(screen.getByText(translate(releasePresentationMessages, 'en', 'community_mod'))).toBeVisible();
  });
});
