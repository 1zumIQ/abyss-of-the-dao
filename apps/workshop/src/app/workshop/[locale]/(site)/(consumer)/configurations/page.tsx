import { DEFAULT_LOCALE, parseLocale, translate } from '@daoyuan/i18n/core';
import type { Metadata } from 'next';

import { messages } from '@/app/workshop/_lib/application-messages';
import { WORKSHOP_UNLISTED_METADATA } from '@/app/workshop/_lib/workshop-metadata';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

import styles from './local-preview-workspace.module.css';
import { LocalPreviewWorkspace } from './LocalPreviewWorkspace';

export const dynamic = 'force-static';
export const revalidate = 31_536_000;

export function generateMetadata({ params }: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  return runPromise(Effect.gen(function* () {
    const locale = parseLocale((yield* portStep(() => params)).locale) ?? DEFAULT_LOCALE;
    return {
      title: translate(messages, locale, 'localpreviewpageheader.configuration'),
      description: translate(messages, locale, 'metadata.configurationDescription'),
      ...WORKSHOP_UNLISTED_METADATA,
    };
  }));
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
