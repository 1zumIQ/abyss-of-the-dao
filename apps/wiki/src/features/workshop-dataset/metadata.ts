import 'server-only';

import type { Metadata } from 'next';
import { translate, type Locale } from '@daoyuan/i18n/core';
import type { WikiEntryKind } from '@daoyuan/content/wiki-dataset/identity';
import { workshopEntryPath, workshopListPath, WORKSHOP_WIKI_PATH } from '@daoyuan/content/wiki-dataset/routes';
import { ogImagePath } from '@daoyuan/sharing/domain';
import { formatWikiTitle } from '@/platform/publishing/metadata';
import { localizedPageMetadata } from '@/platform/publishing/server/page-metadata';
import { messages as loreMessages } from '@/features/lore/messages';

import type { WorkshopEntrySubject } from '@/platform/catalog/workshop-datasets';

import { workshopListTitle } from './breadcrumbs';
import { messages } from './messages';

/** The Workshop source's home: its title, introduction and localized addresses. */
export function workshopHomeMetadata(locale: Locale): Metadata {
  return workshopPageMetadata(
    WORKSHOP_WIKI_PATH,
    translate(messages, locale, 'workshopHome'),
    translate(messages, locale, 'homeIntroduction'),
    locale,
  );
}

/** A Workshop list page: its title, introduction and localized addresses, which no query string varies. */
export function workshopListMetadata(kind: WikiEntryKind, locale: Locale): Metadata {
  return workshopPageMetadata(
    workshopListPath(kind),
    workshopListTitle(locale, kind),
    kind === 'character'
      ? translate(messages, locale, 'charactersIntroduction')
      : translate(loreMessages, locale, 'workshopLoreIntroduction'),
    locale,
  );
}

function workshopPageMetadata(path: string, heading: string, description: string, locale: Locale): Metadata {
  const title = formatWikiTitle(heading);
  const page = localizedPageMetadata(path, locale);
  return {
    ...page,
    title,
    description,
    openGraph: { ...page.openGraph, title, description },
  };
}

/**
 * A Workshop detail page in `locale`: the entry's summary as its
 * description, its localized addresses and image and, when agent-friendly publishing
 * is enabled, its Markdown representation.
 */
export function workshopEntryMetadata({ document, workshopPackage }: WorkshopEntrySubject, locale: Locale): Metadata {
  const socialTitle = formatWikiTitle(document.title);
  const page = localizedPageMetadata(workshopEntryPath(document.kind, document.id), locale, {
    path: ogImagePath({ kind: 'wiki-entry', entryKind: document.kind, entryId: document.id }),
    alt: socialTitle,
  });
  const description = document.summary || undefined;

  return {
    ...page,
    title: formatWikiTitle(document.title, workshopPackage.title),
    description,
    openGraph: { ...page.openGraph, title: socialTitle, description },
  };
}
