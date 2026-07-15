import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { isAgentFriendlyEnabled } from '../../../../../config/agent-friendly.cjs';
import { normalizeVersionKey, VERSION_LABELS } from '@/modules/catalog/versioning';
import { LoreEntryPage } from '../../../../../components/LorePages';
import { markdownPlainTextSummary } from '@/shared/lib';
import { isCanonicalLoreCategory, isCanonicalLoreEntrySlug, loreEntryPath } from '@/modules/catalog/lore/routes';
import { getAllLoreEntryRouteParams } from '@/modules/catalog/lore/query';
import { absoluteAgentUrl, loreMarkdownPath } from '../../../../../server/agent-markdown-paths';
import { getLoreEntryRouteData } from '../../../../../server/lore-data';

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

  const data = await getLoreEntryRouteData(version, rawCategory, rawEntry);
  if (!data) return {};

  const url = loreEntryPath(version, data.entry);
  const alternates = isAgentFriendlyEnabled()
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

  const data = await getLoreEntryRouteData(version, rawCategory, rawEntry);
  if (!data) notFound();
  if (!isCanonicalLoreCategory(rawCategory, data.category) || !isCanonicalLoreEntrySlug(rawEntry, data.entry)) {
    redirect(loreEntryPath(version, data.entry));
  }

  return (
    <LoreEntryPage
      version={version}
      entries={data.entries}
      characterLinks={data.characterLinks}
      entry={data.entry}
      previousEntry={data.previousEntry}
      nextEntry={data.nextEntry}
    />
  );
}
