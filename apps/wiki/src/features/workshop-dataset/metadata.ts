import 'server-only';

import type { Metadata } from 'next';
import { isAgentFriendlyEnabled } from '#publishing/agent-friendly';
import { translate, type Locale } from '@daoyuan/i18n/core';
import type { WikiEntryKind } from '@daoyuan/content/wiki-dataset/identity';
import { workshopEntryPath, workshopListPath } from '@daoyuan/content/wiki-dataset/routes';
import { workshopEntryMarkdownPath } from '@daoyuan/publishing/paths';
import { formatWikiTitle } from '@/platform/publishing/metadata';
import { absoluteAgentUrl } from '@/platform/publishing/server/agent-markdown-paths';
import { messages as loreMessages } from '@/features/lore/messages';

import type { WorkshopEntryView } from '@/shared/workshop/workshop-entry';

import { workshopListTitle } from './breadcrumbs';
import { messages } from './messages';

/** A Workshop list page: its title, introduction and canonical path, which no query string varies. */
export function workshopListMetadata(kind: WikiEntryKind, locale: Locale): Metadata {
  const title = formatWikiTitle(workshopListTitle(locale, kind));
  const description = kind === 'character'
    ? translate(messages, locale, 'charactersIntroduction')
    : translate(loreMessages, locale, 'workshopLoreIntroduction');
  const canonicalPath = workshopListPath(kind);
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
