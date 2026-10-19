import type { Metadata } from 'next';
import { parseLocale, translate } from '@daoyuan/i18n/core';
import { legalPageMessages } from '../_components/legal-messages';
import { getDaoyuanWikiLegalDocument } from '@daoyuan/auth/contracts';
import { DisclaimerContent } from '../_components/DisclaimerContent';

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const locale = parseLocale((await params).locale);
  if (!locale) return {};

  return {
    title: getDaoyuanWikiLegalDocument(locale).title,
    description: translate(legalPageMessages, locale, 'description'),
  };
}

export default function DisclaimerPage() {
  return <DisclaimerContent />;
}
