import { messages } from '@/app/composition/route-messages';
import { parseLocale, translate } from '@daoyuan/i18n/core';
import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { isAgentFriendlyEnabled } from '#publishing/agent-friendly';
import { normalizeVersionKey, VERSION_LABELS } from '@daoyuan/content/versioning';
import { LoreEntryPage } from '@/app/composition/lore/LoreEntryPage';
import { isCanonicalLoreCategory, isCanonicalLoreEntrySlug, loreEntryPath } from '@daoyuan/content/lore/routes';
import { getCharacterNavigationEntries } from '@/modules/catalog/character/query';
import {
  getAllLoreEntryRouteParams,
  getLoreEntryData,
  findLoreSummary,
} from '@/modules/catalog/lore/query';
import {
  absoluteAgentUrl,
} from '@/modules/catalog/publishing/server/agent-markdown-paths';
import {
  loreMarkdownPath,
} from '@daoyuan/publishing/paths';
import { formatWikiTitle } from '@/modules/catalog/publishing/metadata';

type LoreEntryPageParams = {
  version: string;
  category: string;
  entry: string;
};

export const dynamicParams = false;
export const dynamic = 'force-static';
export const revalidate = false;

export async function generateStaticParams() {
  return getAllLoreEntryRouteParams();
}

export async function generateMetadata({ params }: { params: Promise<LoreEntryPageParams & { locale: string }> }): Promise<Metadata> {
  const { locale: rawLocale, version: rawVersion, category: rawCategory, entry: rawEntry } = await params;
  const locale = parseLocale(rawLocale);
  const version = normalizeVersionKey(rawVersion);
  if (!locale || !version) return {};

  const data = await getLoreEntryData(version, rawCategory, rawEntry);
  if (!data) return {};

  const url = loreEntryPath(version, data.entry);
  const alternates = isAgentFriendlyEnabled(process.env)
    ? {
      canonical: url,
      types: {
        'text/markdown': absoluteAgentUrl(loreMarkdownPath(version, data.entry)),
      },
    }
    : { canonical: url };
  const description = await findLoreSummary(version, data.entry)
    ?? translate(messages, locale, 'loreEntryDescription', { p0: VERSION_LABELS[version], p1: data.entry.title, p2: data.entry.category });

  return {
    title: formatWikiTitle(data.entry.title, data.entry.category, VERSION_LABELS[version]),
    description,
    alternates,
    openGraph: {
      title: formatWikiTitle(data.entry.title),
      description,
      url,
    },
  };
}

export default async function LoreEntryRoutePage({ params }: { params: Promise<LoreEntryPageParams> }) {
  const { version: rawVersion, category: rawCategory, entry: rawEntry } = await params;
  const version = normalizeVersionKey(rawVersion);
  if (!version) notFound();

  const [data, characterLinks] = await Promise.all([
    getLoreEntryData(version, rawCategory, rawEntry),
    getCharacterNavigationEntries(version),
  ]);
  if (!data) notFound();
  if (!isCanonicalLoreCategory(rawCategory, data.category) || !isCanonicalLoreEntrySlug(rawEntry, data.entry)) {
    redirect(loreEntryPath(version, data.entry));
  }

  return (
    <LoreEntryPage
      version={version}
      entries={data.entries}
      characterLinks={characterLinks.map(({ name, aliases }) => ({ name, aliases }))}
      entry={data.entry}
      previousEntry={data.previousEntry}
      nextEntry={data.nextEntry}
    />
  );
}
