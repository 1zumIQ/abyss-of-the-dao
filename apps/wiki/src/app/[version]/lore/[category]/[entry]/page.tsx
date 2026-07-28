import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { isAgentFriendlyEnabled } from '#publishing/agent-friendly';
import { normalizeVersionKey, VERSION_LABELS } from '@daoyuan/catalog/versioning';
import { LoreEntryPage } from '@/app/composition/lore/LoreEntryPage';
import { markdownPlainTextSummary } from '@daoyuan/catalog/terms/index';
import { isCanonicalLoreCategory, isCanonicalLoreEntrySlug, loreEntryPath } from '@daoyuan/catalog/lore/routes';
import { getCharacterNavigationEntries } from '@/modules/catalog/character/query';
import {
  getAllLoreEntryRouteParams,
  getLoreEntryData,
} from '@/modules/catalog/lore/query';
import { absoluteAgentUrl, loreMarkdownPath } from '@/modules/catalog/publishing/server';

type LoreEntryPageParams = {
  version: string;
  category: string;
  entry: string;
};

export const dynamicParams = false;

export async function generateStaticParams() {
  return getAllLoreEntryRouteParams();
}

export async function generateMetadata({ params }: { params: Promise<LoreEntryPageParams> }): Promise<Metadata> {
  const { version: rawVersion, category: rawCategory, entry: rawEntry } = await params;
  const version = normalizeVersionKey(rawVersion);
  if (!version) return {};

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
  const description = markdownPlainTextSummary(data.entry.rawText, 120);

  return {
    title: `${data.entry.title} - ${data.entry.category} - ${VERSION_LABELS[version]} - 《道渊》人物小全`,
    description,
    alternates,
    openGraph: {
      title: `${data.entry.title} - 《道渊》设定集`,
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
