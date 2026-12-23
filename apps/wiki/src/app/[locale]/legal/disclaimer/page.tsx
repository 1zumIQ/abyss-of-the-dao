import type { Metadata } from 'next';
import { parseLocale, translate } from '@daoyuan/i18n/core';
import { legalPageMessages } from '../_components/legal-messages';
import { getDaoyuanWikiLegalDocument } from '@daoyuan/auth/contracts';
import { DisclaimerContent } from '../_components/DisclaimerContent';
import { localizedPageMetadata } from '@/platform/publishing/server/page-metadata';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

export function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  return runPromise(Effect.gen(function* () {
    const locale = parseLocale((yield* portStep(() => params)).locale);
    if (!locale) return {};

    const legalDocument = getDaoyuanWikiLegalDocument(locale);
    return {
      title: legalDocument.title,
      description: translate(legalPageMessages, locale, 'description'),
      ...localizedPageMetadata(legalDocument.href, locale),
    };
  }));
}

export default function DisclaimerPage() {
  return <DisclaimerContent />;
}
