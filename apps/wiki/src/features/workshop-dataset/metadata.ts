import 'server-only';

import type { Metadata } from 'next';
import { isAgentFriendlyEnabled } from '#publishing/agent-friendly';
import { translate, type Locale } from '@daoyuan/i18n/core';
import { workshopEntryPath } from '@daoyuan/content/wiki-dataset/routes';
import { workshopEntryMarkdownPath } from '@daoyuan/publishing/paths';
import { formatWikiTitle } from '@/platform/publishing/metadata';
import { absoluteAgentUrl } from '@/platform/publishing/server/agent-markdown-paths';

import { messages } from './messages';
import type { WorkshopEntryView, WorkshopPackageView } from './projection';

const LIST_DESCRIPTIONS = {
  package: 'packageIntroduction',
  lore: 'loreIntroduction',
  category: 'categoryIntroduction',
} as const;

/** A Workshop list page: its package context and canonical path. */
export function workshopListMetadata(
  view: WorkshopPackageView,
  canonicalPath: string,
  locale: Locale,
  list: Readonly<{ kind: keyof typeof LIST_DESCRIPTIONS; heading?: string }>,
): Metadata {
  const { heading } = list;
  const description = translate(messages, locale, LIST_DESCRIPTIONS[list.kind]);
  const title = heading ? formatWikiTitle(heading, view.title) : formatWikiTitle(view.title);
  return {
    title,
    description,
    alternates: { canonical: canonicalPath },
    openGraph: { title, description, url: canonicalPath },
  };
}

/**
 * A Workshop detail page: the entry's summary as its description, its
 * canonical path and, when agent-friendly publishing is enabled, its
 * Markdown representation.
 */
export function workshopEntryMetadata({ document, packageTitle }: WorkshopEntryView): Metadata {
  const url = workshopEntryPath(document.kind, document.id);
  const alternates = isAgentFriendlyEnabled(process.env)
    ? {
      canonical: url,
      types: { 'text/markdown': absoluteAgentUrl(workshopEntryMarkdownPath(document.kind, document.id)) },
    }
    : { canonical: url };
  const description = document.summary || undefined;
  const og = document.images[0]?.og;
  const socialTitle = formatWikiTitle(document.title);

  return {
    title: formatWikiTitle(document.title, packageTitle),
    description,
    alternates,
    openGraph: {
      title: socialTitle,
      description,
      url,
      ...(og ? { images: [{ url: og.url, width: og.width, height: og.height, alt: document.title }] } : {}),
    },
  };
}
