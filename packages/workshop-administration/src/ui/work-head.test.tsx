/** @vitest-environment jsdom */

import { translate, type MessageParameters } from '@daoyuan/i18n/core';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { flushPendingUpdates } from '@daoyuan/config/testing/flush-pending-updates';
import { MobileShell, type MobileShellLinkComponentProps } from '@daoyuan/ui/mobile-shell';

import { AdministrationPage } from './admin-page';
import { messages } from './work-messages';
import { messages as sharedMessages } from './shared-messages';
import { WorkFrame, type WorkHeadPackage } from './work-head';

const t = (key: keyof typeof messages.en, parameters?: MessageParameters) =>
  translate(messages, 'en', key, parameters);
const tShared = (key: keyof typeof sharedMessages.en, parameters?: MessageParameters) =>
  translate(sharedMessages, 'en', key, parameters);
const OPEN_PUBLIC = t('packagegovernance.openInPublicDirectory');
const COPY_ID = t('packagegovernance.copyPackageId');

const router = vi.hoisted(() => ({ replace: vi.fn(), push: vi.fn(), prefetch: vi.fn() }));

vi.mock('next/navigation', () => ({ useRouter: () => router, usePathname: () => '/workshop/admin/packages' }));
vi.mock('next/link', () => ({
  default: ({ prefetch: _prefetch, replace: _replace, scroll: _scroll, ...props }: ComponentProps<'a'> & {
    prefetch?: boolean | null;
    replace?: boolean;
    scroll?: boolean;
  }) => <a {...props} />,
}));

const publisherId = `pub_v1_${'a'.repeat(32)}`;
const packageRecordId = '019b1022-8a8e-7a86-96e8-3d458ac39c01';
const packageId = `mod:${publisherId}.azure_cloud_sect`;
const work: WorkHeadPackage = {
  packageRecordId,
  packageId,
  packageType: 'mod',
  title: '青云宗扩展',
  publisher: { publisherId, displayName: '清风', username: 'qingfeng' },
  firstPublishedAt: '2026-03-18T04:00:00.000Z',
  latestVersion: '0.9.4',
  releaseCount: 12,
  wikiEntryCount: 23,
  availability: 'available',
  availabilityRevision: 2,
  availabilityUpdatedAt: '2026-03-18T04:00:00.000Z',
  unlistedBy: null,
};

function TestLink(props: MobileShellLinkComponentProps) {
  return <a {...props} />;
}

function renderWork(pkg: WorkHeadPackage = work) {
  return render(
    <MobileShell linkComponent={TestLink} menuFooterItems={[]} tabs={[]} title="Workshop">
      <AdministrationPage entityHead lead="" section="packages" title={pkg.title}>
        <WorkFrame actionsDisabled={false} current="versions" pkg={pkg} />
      </AdministrationPage>
    </MobileShell>,
  );
}

async function openPhoneMenu() {
  fireEvent.pointerDown(
    within(screen.getByRole('banner')).getByRole('button', { name: t('packagegovernance.moreFor', { title: '青云宗扩展' }) }),
    { button: 0, ctrlKey: false },
  );
  await flushPendingUpdates();
  return screen.getByRole('menu');
}

const writeText = vi.fn(async (_text: string) => undefined);

beforeEach(() => {
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
});

afterEach(() => {
  vi.clearAllMocks();
});

describe('A work on a phone', () => {
  it('leads the top bar back to Works', () => {
    renderWork();

    expect(within(screen.getByRole('banner')).getByRole('link', { name: t('workhead.backToWorks') }))
      .toHaveAttribute('href', '/workshop/admin/packages');
  });

  it('carries the head\'s actions in the top bar menu, unlisting last', async () => {
    renderWork();

    const menu = await openPhoneMenu();

    expect(within(menu).getAllByRole('menuitem').map((item) => item.textContent))
      .toEqual([OPEN_PUBLIC, COPY_ID, t('packagegovernance.unlist')]);
  });

  it('opens the unlisting reason from the menu', async () => {
    renderWork();
    const menu = await openPhoneMenu();

    // The item names its target: "Unlist… 青云宗扩展".
    fireEvent.click(within(menu).getByRole('menuitem', { name: `${t('packagegovernance.unlist')} 青云宗扩展` }));
    await flushPendingUpdates();

    expect(screen.getByRole('textbox', { name: t('packagemoderationaction.unlistingReason') })).toBeInTheDocument();
  });

  it('opens the public page from the menu', async () => {
    renderWork();

    fireEvent.click(within(await openPhoneMenu()).getByRole('menuitem', { name: OPEN_PUBLIC }));

    expect(router.push).toHaveBeenCalledWith(`/workshop/packages/${encodeURIComponent(packageId)}`);
  });

  it('copies the package ID from the menu and says so in the top bar', async () => {
    renderWork();

    fireEvent.click(within(await openPhoneMenu()).getByRole('menuitem', { name: COPY_ID }));

    await waitFor(() => expect(writeText).toHaveBeenCalledWith(packageId));
    expect(await within(screen.getByRole('banner')).findByText(tShared('administrationlist.copied'))).toBeInTheDocument();
  });

  it('offers restoring an unlisted work, which has no public page', async () => {
    const operator = { publisherId, displayName: 'Moderator', username: 'moderator' };
    renderWork({ ...work, availability: 'withdrawn', availabilityRevision: 3, unlistedBy: operator });

    expect(within(await openPhoneMenu()).getAllByRole('menuitem').map((item) => item.textContent))
      .toEqual([COPY_ID, t('packagegovernance.restore')]);
  });
});
