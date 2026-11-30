import 'server-only';

import type { Metadata } from 'next';
import { isAgentFriendlyEnabled } from '#publishing/agent-friendly';
import { translate, type Locale } from '@daoyuan/i18n/core';
import type { WikiEntryKind } from '@daoyuan/content/wiki-dataset/identity';
import { workshopEntryPath, workshopListPath } from '@daoyuan/content/wiki-dataset/routes';
import { workshopEntryMarkdownPath } from '@daoyuan/publishing/paths';
import { formatWikiTitle, localizedPageMetadata } from '@/platform/publishing/metadata';
import { absoluteAgentUrl } from '@/platform/publishing/server/agent-markdown-paths';
import { messages as loreMessages } from '@/features/lore/messages';

import type { WorkshopEntryView } from '@/shared/workshop/workshop-entry';

import { workshopListTitle } from './breadcrumbs';
import { messages } from './messages';

/** A Workshop list page: its title, introduction and localized addresses, which no query string varies. */
export function workshopListMetadata(kind: WikiEntryKind, locale: Locale): Metadata {
  const title = formatWikiTitle(workshopListTitle(locale, kind));
  const description = kind === 'character'
    ? translate(messages, locale, 'charactersIntroduction')
    : translate(loreMessages, locale, 'workshopLoreIntroduction');
  const page = localizedPageMetadata(workshopListPath(kind), locale);
  return {
    title,
    description,
    alternates: page.alternates,
    openGraph: { ...page.openGraph, title, description },
  };
}

/**
 * A Workshop detail page in `locale`: the entry's summary as its
 * description, its localized addresses and, when agent-friendly publishing is
 * enabled, its Markdown representation.
 */
export function workshopEntryMetadata({ document, packageTitle }: WorkshopEntryView, locale: Locale): Metadata {
  const page = localizedPageMetadata(
    workshopEntryPath(document.kind, document.id),
    locale,
    isAgentFriendlyEnabled(process.env)
      ? { 'text/markdown': absoluteAgentUrl(workshopEntryMarkdownPath(document.kind, document.id)) }
      : undefined,
  );
  const description = document.summary || undefined;
  const og = document.images[0]?.og;
  const socialTitle = formatWikiTitle(document.title);

  return {
    title: formatWikiTitle(document.title, packageTitle),
    description,
    alternates: page.alternates,
    openGraph: {
      ...page.openGraph,
      title: socialTitle,
      description,
      ...(og ? { images: [{ url: og.url, width: og.width, height: og.height, alt: document.title }] } : {}),
    },
  };
}
