import { DEFAULT_LOCALE, parseLocale, translate } from '@daoyuan/i18n/core';
import type { Metadata } from 'next';

import { messages } from '@/app/workshop/_lib/application-messages';

import styles from './local-preview-workspace.module.css';
import { LocalPreviewWorkspace } from './LocalPreviewWorkspace';

export const dynamic = 'force-static';
export const revalidate = 31_536_000;

export async function generateMetadata({ params }: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const locale = parseLocale((await params).locale) ?? DEFAULT_LOCALE;
  return {
    title: translate(messages, locale, 'localpreviewpageheader.configuration'),
    description: translate(messages, locale, 'metadata.configurationDescription'),
    robots: { index: false, follow: false, noarchive: true },
  };
}

/**
 * This Server Component is deliberately independent from a Registry generation.
 * The consumer layout owns the anonymous browser session and its verified Index.
 * Cache the shared shell with the other public consumer pages; personal preview
 * state and artifact authorization are loaded only in the browser.
 */
export default function WorkshopConfigurationsPage() {
  return (
    <div className={`l-container l-stack ${styles.page}`}>
      <LocalPreviewWorkspace />
    </div>
  );
}
