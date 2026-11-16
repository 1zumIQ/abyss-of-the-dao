/** @vitest-environment jsdom */

import { render } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';

import type { PublicPackageListItemV1 } from '@daoyuan/registry/domain/contracts';

import { PackageCard } from './PackageCard';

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
  it('stacks the type on the first row and the version on its own second row', () => {
    const { container } = render(<PackageCard item={item} downloadCount={null} />);
    const badges = container.querySelector('.c-pub-card__badges');
    const rows = Array.from(badges?.children ?? []);
    expect(rows.map((row) => row.className)).toEqual(['c-pub-card__type', 'c-pub-card__media-version']);
    expect(rows[0]).toHaveTextContent(/^MOD$/u);
    expect(rows[1]).toHaveTextContent('v1.2.0');
  });

  it('leaves the version to the placeholder art when there is no thumbnail', () => {
    const { container } = render(<PackageCard item={{ ...item, thumbnail: null }} downloadCount={null} />);
    expect(container.querySelector('.c-pub-card__media-version')).toBeNull();
  });
});
