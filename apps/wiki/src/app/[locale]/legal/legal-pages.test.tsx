/** @vitest-environment jsdom */

import { act, render, screen, within } from '@testing-library/react';
import {
  DAOYUAN_WIKI_LEGAL_DOCUMENT,
  DAOYUAN_WIKI_LEGAL_EFFECTIVE_DATE,
  DAOYUAN_WIKI_LEGAL_VERSION,
  getDaoyuanWikiLegalDocument,
} from '@daoyuan/auth/contracts';
import { setClientLocale } from '@daoyuan/i18n/browser';
import { LocaleProvider } from '@daoyuan/i18n/react';
import { beforeEach, describe, expect, it } from 'vitest';

import DisclaimerPage, { generateMetadata } from './disclaimer/page';
import LegalLayout from './layout';

describe('disclaimer legal page', () => {
  beforeEach(() => { setClientLocale('en'); });
  it('renders the sole canonical legal document and current version', async () => {
    const metadata = await generateMetadata({ params: Promise.resolve({ locale: 'en' }) });
    render(<DisclaimerPage />);

    expect(metadata.title).toBe(DAOYUAN_WIKI_LEGAL_DOCUMENT.title);
    expect(screen.getByRole('heading', {
      level: 1,
      name: DAOYUAN_WIKI_LEGAL_DOCUMENT.title,
    })).toBeInTheDocument();
    expect(screen.getAllByText(DAOYUAN_WIKI_LEGAL_VERSION)).toHaveLength(
      DAOYUAN_WIKI_LEGAL_EFFECTIVE_DATE === DAOYUAN_WIKI_LEGAL_VERSION ? 2 : 1,
    );
    expect(screen.getAllByRole('link', {
      name: DAOYUAN_WIKI_LEGAL_DOCUMENT.contactEmail,
    })[0]).toHaveAttribute(
      'href',
      `mailto:${DAOYUAN_WIKI_LEGAL_DOCUMENT.contactEmail}`,
    );
    const discordPrivacyLink = screen.getByRole('link', { name: "Discord privacy policy" });
    expect(discordPrivacyLink).toHaveAttribute(
      'href',
      'https://discord.com/privacy',
    );
    expect(screen.getByRole('link', {
      name: /Contact Discord.*privacy team/u,
    })).toHaveAttribute('href', 'mailto:privacy@discord.com');
  });

  it('switches the complete document to Chinese while retaining its consent version and links', async () => {
    const metadata = await generateMetadata({ params: Promise.resolve({ locale: 'zh' }) });
    expect(metadata.title).toBe(getDaoyuanWikiLegalDocument('zh').title);
    expect(metadata.description).toContain('服务条款');
    render(<LocaleProvider><DisclaimerPage /></LocaleProvider>);
    act(() => { setClientLocale('zh'); });
    expect(screen.getByRole('heading', { level: 1, name: getDaoyuanWikiLegalDocument('zh').title })).toBeInTheDocument();
    expect(screen.getAllByText(DAOYUAN_WIKI_LEGAL_VERSION)).toHaveLength(2);
    expect(screen.getByRole('link', { name: 'Discord 隐私政策' })).toHaveAttribute('href', 'https://discord.com/privacy');
    expect(screen.getByRole('link', { name: '联系 Discord 隐私团队' })).toHaveAttribute('href', 'mailto:privacy@discord.com');
  });

  it('names the Chinese legal document address canonical with both languages as alternates', async () => {
    const metadata = await generateMetadata({ params: Promise.resolve({ locale: 'zh' }) });

    expect(metadata.alternates).toEqual({
      canonical: '/zh/legal/disclaimer',
      languages: { en: '/legal/disclaimer', zh: '/zh/legal/disclaimer', 'x-default': '/legal/disclaimer' },
    });
  });

  it('links the header navigation to the canonical legal document', () => {
    render(<LegalLayout><div>content</div></LegalLayout>);

    const navigation = screen.getByRole('navigation', { name: "Legal documents" });
    expect(within(navigation).getAllByRole('link')).toHaveLength(1);
    expect(within(navigation).getByRole('link', { name: "Terms and notices" })).toHaveAttribute(
      'href',
      '/legal/disclaimer',
    );
  });
});
