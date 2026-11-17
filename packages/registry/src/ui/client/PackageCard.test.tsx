/** @vitest-environment jsdom */

import { render, screen, within } from '@testing-library/react';
import { translate } from '@daoyuan/i18n/core';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';

import type { PublicPackageListItemV1 } from '@daoyuan/registry/domain/contracts';
import { registryMessages } from '@daoyuan/registry/messages';

import { PackageCard } from './PackageCard';

const t = (key: keyof typeof registryMessages.en) => translate(registryMessages, 'en', key);

vi.mock('next/navigation', () => ({
  useRouter: () => ({ back: vi.fn() }),
}));

vi.mock('next/link', () => ({
  default: ({ href, prefetch: _prefetch, ...props }: { href: string; prefetch?: boolean | null; children?: ReactNode }) => (
    <a href={href} {...props} />
  ),
}));

const PUBLISHER_ID = `pub_v1_${'a'.repeat(32)}`;

const item: PublicPackageListItemV1 = {
  packageId: `mod:${PUBLISHER_ID}.snow`,
  type: 'mod',
  publisher: { publisherId: PUBLISHER_ID, currentDisplayName: 'Snow Author', currentAvatarUrl: null },
  thumbnail: { url: 'https://example.test/snow.webp', width: 16, height: 9, blurDataURL: 'data:image/webp;base64,AAAA' },
  latestRelease: {
    version: '1.2.0',
    displayName: 'Snow',
    summary: 'A quiet snow package',
    tags: [],
    publishedAt: '2026-07-19T02:00:00.000Z',
  },
};

describe('PackageCard cover corner', () => {
  it('reads the type before the version over a thumbnail', () => {
    render(<PackageCard item={item} downloadCount={null} />);
    const card = within(screen.getByRole('article'));

    const type = card.getByText(t('community_mod'));
    // The version pill is the one titled with the version; the placeholder art under the image sets it untitled.
    const version = card.getByTitle('v1.2.0');
    expect(version).toHaveTextContent('v1.2.0');
    // Reading order is the requirement: the type comes first, the version after it.
    expect(type.compareDocumentPosition(version) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('leaves the version to the placeholder art when there is no thumbnail', () => {
    render(<PackageCard item={{ ...item, thumbnail: null }} downloadCount={null} />);
    const card = within(screen.getByRole('article'));

    expect(card.queryByTitle('v1.2.0')).not.toBeInTheDocument();
    expect(card.getAllByText('v1.2.0')).toHaveLength(1);
  });
});
