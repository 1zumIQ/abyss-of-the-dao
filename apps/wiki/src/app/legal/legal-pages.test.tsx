/** @vitest-environment jsdom */

import { act, render, screen, within } from '@testing-library/react';
import {
  DAOYUAN_WIKI_LEGAL_DOCUMENT,
  DAOYUAN_WIKI_LEGAL_EFFECTIVE_DATE,
  DAOYUAN_WIKI_LEGAL_VERSION,
  getDaoyuanWikiLegalDocument,
} from '@daoyuan/auth/contracts';
import { setClientLocale } from '@daoyuan/i18n/browser';
import { translate } from '@daoyuan/i18n/core';
import { LocaleProvider } from '@daoyuan/i18n/react';
import { disclaimerMessages } from './_components/disclaimer-messages';
import { beforeEach, describe, expect, it } from 'vitest';

import DisclaimerPage, { metadata } from './disclaimer/page';
import LegalLayout from './layout';

describe('disclaimer legal page', () => {
  beforeEach(() => { setClientLocale('en'); });
  it('renders the sole canonical legal document and current version', () => {
    const { container } = render(<DisclaimerPage />);

    expect(metadata.title).toBe(DAOYUAN_WIKI_LEGAL_DOCUMENT.title);
    expect(screen.getByRole('heading', {
      level: 1,
      name: DAOYUAN_WIKI_LEGAL_DOCUMENT.title,
    })).toBeInTheDocument();
    expect(screen.getAllByText(DAOYUAN_WIKI_LEGAL_VERSION)).toHaveLength(
      DAOYUAN_WIKI_LEGAL_EFFECTIVE_DATE === DAOYUAN_WIKI_LEGAL_VERSION ? 2 : 1,
    );
    expect(container).toHaveTextContent('Workshop');
    expect(container).toHaveTextContent("Personal information notice");
    expect(container).toHaveTextContent("Operator: DaoYuan WIKI");
    expect(container).toHaveTextContent("This service is not provided in mainland China");
    expect(container).toHaveTextContent("does not designate mainland Chinese law or courts as the default");
    expect(container).toHaveTextContent("expires when sign-in completes or within a short period");
    expect(container).toHaveTextContent("record used to confirm sign-in for up to 30 days");
    expect(container).toHaveTextContent("only for the short period necessary for that purpose");
    expect(container).toHaveTextContent("Access and security records generally do not exceed 7 days");
    expect(container).toHaveTextContent('Discord');
    expect(container).toHaveTextContent("Website operation, content delivery and security providers");
    expect(container).toHaveTextContent("Data and file storage providers");
    expect(container).toHaveTextContent("Interaction, statistics and abuse prevention providers");
    expect(container).toHaveTextContent("Email and user support providers");
    expect(container).toHaveTextContent("Providing technical or support services alone does not allow them to independently use");
    expect(container).toHaveTextContent("ask about the specific current providers, principal processing locations and safeguards");
    expect(screen.getAllByRole('link', {
      name: DAOYUAN_WIKI_LEGAL_DOCUMENT.contactEmail,
    })[0]).toHaveAttribute(
      'href',
      `mailto:${DAOYUAN_WIKI_LEGAL_DOCUMENT.contactEmail}`,
    );
    expect(container).not.toHaveTextContent("User agreement");
    expect(container).not.toHaveTextContent("Privacy policy");
    expect(container).not.toHaveTextContent("laws of the mainland People's Republic of China");
    expect(container).not.toHaveTextContent("under fourteen years old");
    const discordPrivacyLink = screen.getByRole('link', { name: "Discord privacy policy" });
    expect(discordPrivacyLink).toHaveAttribute(
      'href',
      'https://discord.com/privacy',
    );
    expect(within(discordPrivacyLink.closest('li')!).getByRole('link', {
      name: /Contact Discord.*privacy team/u,
    })).toHaveAttribute('href', 'mailto:privacy@discord.com');
    for (const internalDetail of [
      'Sentry',
      'Redis',
      'IndexedDB',
      'HttpOnly',
      'localStorage',
      'sessionStorage',
      'identify scope',
      'OAuth',
      'Registry',
      'CDN',
      'Cloudflare',
      'Neon',
      'Databricks',
      'Upstash',
      "10 minutes",
      "48 hours",
    ]) {
      expect(container).not.toHaveTextContent(internalDetail);
    }
    expect(container.textContent).not.toContain("DaoYuan (game)");
  });

  it('switches the complete document to Chinese while retaining its consent version and links', () => {
    const { container } = render(<LocaleProvider><DisclaimerPage /></LocaleProvider>);
    act(() => { setClientLocale('zh'); });
    expect(screen.getByRole('heading', { level: 1, name: getDaoyuanWikiLegalDocument('zh').title })).toBeInTheDocument();
    for (const key of ['serviceRegion', 'licenseLimits', 'securityRetention', 'privacyRights', 'mandatoryLiability', 'law'] as const) {
      expect(container).toHaveTextContent(translate(disclaimerMessages, 'zh', key));
    }
    expect(screen.getAllByText(DAOYUAN_WIKI_LEGAL_VERSION)).toHaveLength(2);
    expect(screen.getByRole('link', { name: translate(disclaimerMessages, 'zh', 'discordPrivacyLink') })).toHaveAttribute('href', 'https://discord.com/privacy');
    expect(screen.getByRole('link', { name: '联系 Discord 隐私团队' })).toHaveAttribute('href', 'mailto:privacy@discord.com');
  });

  it('shows one concise legal document title in the header', () => {
    render(<LegalLayout><div>content</div></LegalLayout>);

    const navigation = screen.getByRole('navigation', { name: "Legal documents" });
    expect(within(navigation).getAllByRole('link')).toHaveLength(1);
    expect(within(navigation).getByRole('link', { name: "Terms and notices" })).toHaveAttribute(
      'href',
      '/legal/disclaimer',
    );
    expect(navigation).not.toHaveTextContent("DaoYuan WIKI");
  });
});
