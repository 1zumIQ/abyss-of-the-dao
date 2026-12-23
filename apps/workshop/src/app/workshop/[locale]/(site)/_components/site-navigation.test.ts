import { translate } from '@daoyuan/i18n/core';
import { describe, expect, it } from 'vitest';

import { buildWorkshopSiteNavigation, isDirectoryListing } from './site-navigation';
import { messages } from './site-navigation-messages';

const translateCopy = (key: keyof (typeof messages)['en']) => translate(messages, 'en', key);

function navigation(pathname: string, embedMode: 'embed' | 'independent' = 'independent') {
  return buildWorkshopSiteNavigation(pathname, embedMode, translateCopy);
}

function activeItem(pathname: string) {
  return navigation(pathname).items.find((item) => item.active)?.label;
}

function activeTab(pathname: string) {
  return navigation(pathname).tabs.find((tab) => tab.active)?.label;
}

describe('Workshop site navigation', () => {
  it('lists the four sections with their public routes', () => {
    expect(navigation('/workshop').items.map(({ href, label }) => [href, label])).toEqual([
      ['/workshop', translateCopy('sitenavigation.publicDirectory')],
      ['/workshop/configurations', translateCopy('sitenavigation.localPreview')],
      ['/workshop/dashboard', translateCopy('sitenavigation.creationCenter')],
      ['/workshop/admin/packages', translateCopy('sitenavigation.administration')],
    ]);
    expect(navigation('/workshop').home).toBe('/workshop');
  });

  it.each([
    ['/workshop/packages/example', translateCopy('sitenavigation.publicDirectory'), translateCopy('sitenavigation.directoryTab'), translateCopy('sitenavigation.publicDirectory')],
    ['/workshop/configurations', translateCopy('sitenavigation.localPreview'), translateCopy('sitenavigation.configurationTab'), translateCopy('sitenavigation.configurationTitle')],
    ['/workshop/dashboard', translateCopy('sitenavigation.creationCenter'), translateCopy('sitenavigation.createTab'), translateCopy('sitenavigation.creationCenter')],
    ['/workshop/create', translateCopy('sitenavigation.creationCenter'), translateCopy('sitenavigation.createTab'), translateCopy('sitenavigation.creationCenter')],
    ['/workshop/drafts/draft-1/basic', translateCopy('sitenavigation.creationCenter'), translateCopy('sitenavigation.createTab'), translateCopy('sitenavigation.creationCenter')],
    ['/workshop/admin/publishers', translateCopy('sitenavigation.administration'), translateCopy('sitenavigation.adminTab'), translateCopy('sitenavigation.administration')],
    ['/workshop/review', translateCopy('sitenavigation.administration'), translateCopy('sitenavigation.adminTab'), translateCopy('sitenavigation.administration')],
  ])('marks %s as %s with the %s tab and title %s', (pathname, item, tab, title) => {
    expect(activeItem(pathname)).toBe(item);
    expect(activeTab(pathname)).toBe(tab);
    expect(navigation(pathname).title).toBe(title);
  });

  it('offers the creation center shortcut outside its own section', () => {
    expect(navigation('/workshop/configurations').shortcut)
      .toEqual({ href: '/workshop/dashboard', label: translateCopy('sitenavigation.creationCenter') });
    expect(navigation('/workshop/dashboard').shortcut).toBeUndefined();
  });

  it('isolates administration and hides the Wiki destination inside Tavern', () => {
    const embedded = navigation('/workshop', 'embed');
    expect(embedded.items.find((item) => item.label === translateCopy('sitenavigation.administration'))?.isolatedWhenEmbedded)
      .toBe(true);
    expect(embedded.tabs.find((tab) => tab.key === 'administration')).toMatchObject({
      ariaLabel: 'Admin (opens in a new window)',
      external: true,
      target: '_blank',
      rel: 'noopener noreferrer',
    });
    expect(embedded.tabs.find((tab) => tab.key === 'wiki')?.hidden).toBe(true);
    expect(navigation('/workshop').tabs.find((tab) => tab.key === 'wiki')).toMatchObject({
      href: '/',
      standalone: true,
      hidden: false,
    });
  });

  it('selects the directory and workspace layouts by route', () => {
    expect(navigation('/workshop')).toMatchObject({ directory: true, workspace: false });
    expect(navigation('/workshop/publishers/p-1')).toMatchObject({ directory: true });
    expect(navigation('/workshop/packages/p-1')).toMatchObject({ directory: false });
    expect(navigation('/workshop/drafts/d-1/basic')).toMatchObject({ workspace: true });
    expect(navigation('/workshop/review')).toMatchObject({ workspace: false });
    expect(navigation('/workshop/review/submissions/s-1')).toMatchObject({ workspace: false });
    expect(navigation('/workshop/admin/packages')).toMatchObject({ workspace: false });
    expect(isDirectoryListing('/workshop/publishers/p-1')).toBe(true);
    expect(isDirectoryListing('/workshop/dashboard')).toBe(false);
  });
});
