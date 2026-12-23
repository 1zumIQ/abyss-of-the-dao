/** @vitest-environment jsdom */

import { translate, type MessageParameters } from '@daoyuan/i18n/core';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { EffectRunnerProvider } from '@daoyuan/effect-kit/react';
import { makeTestRunner, type TestRunner } from '@daoyuan/effect-kit/testing';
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

let test: TestRunner;

function renderWork(pkg: WorkHeadPackage = work) {
  return render(
    <EffectRunnerProvider runner={test.runner}>
      <MobileShell linkComponent={TestLink} menuFooterItems={[]} tabs={[]} title="Workshop">
        <AdministrationPage entityHead lead="" section="packages" title={pkg.title}>
          <WorkFrame actionsDisabled={false} current="versions" pkg={pkg} />
        </AdministrationPage>
      </MobileShell>
    </EffectRunnerProvider>,
  );
}

async function openPhoneMenu() {
  fireEvent.pointerDown(
    within(screen.getByRole('banner')).getByRole('button', { name: t('packagegovernance.moreFor', { title: '青云宗扩展' }) }),
    { button: 0, ctrlKey: false },
  );
  return screen.findByRole('menu');
}

const writeText = vi.fn(async (_text: string) => undefined);

beforeEach(() => {
  test = makeTestRunner();
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
});

afterEach(async () => {
  await test.dispose();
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

    // The item names its target without an ellipsis: "Unlist 青云宗扩展".
    fireEvent.click(within(menu).getByRole('menuitem', { name: `${t('packagemoderationaction.unlist')} 青云宗扩展` }));

    expect(await screen.findByRole('textbox', { name: t('packagemoderationaction.unlistingReason') })).toBeInTheDocument();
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

  it('clears the copy confirmation after 1.6 seconds', async () => {
    renderWork();
    fireEvent.click(within(await openPhoneMenu()).getByRole('menuitem', { name: COPY_ID }));
    const banner = within(screen.getByRole('banner'));
    await banner.findByText(tShared('administrationlist.copied'));

    await act(() => test.advance('1599 millis'));
    expect(banner.getByText(tShared('administrationlist.copied'))).toBeInTheDocument();
    await act(() => test.advance('1 millis'));
    expect(banner.queryByText(tShared('administrationlist.copied'))).not.toBeInTheDocument();
  });

  it('restarts the copy confirmation when the ID is copied again', async () => {
    renderWork();
    fireEvent.click(within(await openPhoneMenu()).getByRole('menuitem', { name: COPY_ID }));
    const banner = within(screen.getByRole('banner'));
    await banner.findByText(tShared('administrationlist.copied'));
    await act(() => test.advance('1 second'));
    fireEvent.click(within(await openPhoneMenu()).getByRole('menuitem', { name: COPY_ID }));
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(2));

    await act(() => test.advance('1 second'));

    expect(banner.getByText(tShared('administrationlist.copied'))).toBeInTheDocument();
  });

  it('offers restoring an unlisted work, which has no public page', async () => {
    const operator = { publisherId, displayName: 'Moderator', username: 'moderator' };
    renderWork({ ...work, availability: 'withdrawn', availabilityRevision: 3, unlistedBy: operator });

    expect(within(await openPhoneMenu()).getAllByRole('menuitem').map((item) => item.textContent))
      .toEqual([COPY_ID, t('packagegovernance.restore')]);
  });
});
