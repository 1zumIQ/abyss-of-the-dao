import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { notFound } from 'next/navigation';
import { parseLocale, SUPPORTED_LOCALES } from '@daoyuan/i18n/core';
import { WIKI_DOCUMENT_VIEWPORT, WikiDocument, wikiDocumentMetadata } from '@/app/composition/WikiDocument';
import { EmbedThemeBootstrap } from '@/features/modal/embed/EmbedThemeBootstrap';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

export const viewport = WIKI_DOCUMENT_VIEWPORT;

export function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  return runPromise(Effect.gen(function* () {
    // Embeds render inside host pages; search results name the canonical page.
    return { ...(yield* portStep(() => wikiDocumentMetadata(params))), robots: { index: false } };
  }));
}

export function generateStaticParams() {
  return SUPPORTED_LOCALES.map((locale) => ({ locale }));
}

/** The root layout of the embeds: the Wiki document without the site around it. */
export default function EmbedLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ locale: string }>;
}) {
  return runPromise(Effect.gen(function* () {
    const locale = parseLocale((yield* portStep(() => params)).locale);
    if (!locale) notFound();

    return (
      <WikiDocument locale={locale}>
        <EmbedThemeBootstrap />
        {children}
      </WikiDocument>
    );
  }));
}
