import type { Metadata } from 'next';
import { parseLocale, translate } from '@daoyuan/i18n/core';
import { legalPageMessages } from '../_components/legal-messages';
import { getDaoyuanWikiLegalDocument } from '@daoyuan/auth/contracts';
import { DisclaimerContent } from '../_components/DisclaimerContent';
import { localizedPageMetadata } from '@/platform/publishing/metadata';

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const locale = parseLocale((await params).locale);
  if (!locale) return {};

  const legalDocument = getDaoyuanWikiLegalDocument(locale);
  return {
    title: legalDocument.title,
    description: translate(legalPageMessages, locale, 'description'),
    ...localizedPageMetadata(legalDocument.href, locale),
  };
}

export default function DisclaimerPage() {
  return <DisclaimerContent />;
}
