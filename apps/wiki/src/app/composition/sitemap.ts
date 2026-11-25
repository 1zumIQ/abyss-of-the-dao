import type { MetadataRoute } from 'next';
import {
  DAOYUAN_WIKI_LEGAL_DOCUMENT,
  DAOYUAN_WIKI_LEGAL_EFFECTIVE_DATE,
} from '@daoyuan/auth/contracts';
import { characterPath } from '@daoyuan/content/character/routes';
import { LORE_CATEGORIES } from '@daoyuan/content/lore/domain';
import { loreCategoryPath, loreEntryPath, loreIndexPath } from '@daoyuan/content/lore/routes';
import { WIKI_ENTRY_KINDS, type WikiEntryKind } from '@daoyuan/content/wiki-dataset/identity';
import { workshopEntryPath, workshopListPath } from '@daoyuan/content/wiki-dataset/routes';
import { resolveMetadataBaseUrl } from '@/platform/publishing/server/site-url';
import {
  loadPublishedVersionKeys,
  wikiCatalogSource,
  wikiWorkshopDatasets,
} from '@/platform/catalog';

const LEGAL_DOCUMENT_LAST_MODIFIED = new Date(
  `${DAOYUAN_WIKI_LEGAL_EFFECTIVE_DATE}T00:00:00+08:00`,
);

/**
 * The Workshop list of a kind and every entry its index lists; nothing when
 * the catalog publishes no entry of the kind. Indexes carry no publication
 * time, so the entries name none.
 */
async function workshopListEntries(baseUrl: string, kind: WikiEntryKind): Promise<MetadataRoute.Sitemap> {
  const index = await wikiWorkshopDatasets.findIndex(kind);
  const entries = index === null ? [] : 'characters' in index ? index.characters : index.lore;
  if (entries.length === 0) return [];
  return [
    { url: `${baseUrl}${workshopListPath(kind)}`, changeFrequency: 'daily', priority: 0.7 },
    ...entries.map(({ id }) => ({
      url: `${baseUrl}${workshopEntryPath(kind, id)}`,
      changeFrequency: 'monthly' as const,
      priority: kind === 'character' ? 0.55 : 0.45,
    })),
  ];
}

export async function wikiSitemap(includeWorkshop: boolean): Promise<MetadataRoute.Sitemap> {
  const baseUrl = resolveMetadataBaseUrl().origin;

  const versionInfo = await Promise.all(
    (await loadPublishedVersionKeys()).map(async (version) => {
      const index = await wikiCatalogSource.loadDatasetIndex(version);
      return {
        version,
        generatedAt: new Date(index.generatedAt),
        characters: index.characters,
      };
    })
  );

  const latestGeneratedAt = versionInfo.reduce(
    (latest, current) => (current.generatedAt > latest ? current.generatedAt : latest),
    new Date(0)
  );

  const entries: MetadataRoute.Sitemap = [];

  entries.push({
    url: `${baseUrl}/`,
    lastModified: latestGeneratedAt,
    changeFrequency: 'daily',
    priority: 1.0,
  });

  entries.push({
    url: `${baseUrl}${DAOYUAN_WIKI_LEGAL_DOCUMENT.href}`,
    lastModified: LEGAL_DOCUMENT_LAST_MODIFIED,
    changeFrequency: 'yearly',
    priority: 0.3,
  });

  for (const { version, generatedAt } of versionInfo) {
    entries.push({
      url: `${baseUrl}/${version}`,
      lastModified: generatedAt,
      changeFrequency: 'weekly',
      priority: 0.8,
    });
  }

  for (const { version } of versionInfo) {
    const loreIndex = await wikiCatalogSource.loadLoreIndex(version);
    const loreGeneratedAt = new Date(loreIndex.generatedAt);

    entries.push({
      url: `${baseUrl}${loreIndexPath(version)}`,
      lastModified: loreGeneratedAt,
      changeFrequency: 'weekly',
      priority: 0.7,
    });

    for (const category of LORE_CATEGORIES) {
      if (loreIndex.stats.byCategory[category] <= 0) continue;
      entries.push({
        url: `${baseUrl}${loreCategoryPath(version, category)}`,
        lastModified: loreGeneratedAt,
        changeFrequency: 'monthly',
        priority: 0.55,
      });
    }

    for (const entry of loreIndex.entries) {
      entries.push({
        url: `${baseUrl}${loreEntryPath(version, entry)}`,
        lastModified: loreGeneratedAt,
        changeFrequency: 'monthly',
        priority: 0.5,
      });
    }
  }

  for (const { version, generatedAt, characters } of versionInfo) {
    for (const { name } of characters) {
      entries.push({
        url: `${baseUrl}${characterPath(version, name)}`,
        lastModified: generatedAt,
        changeFrequency: 'monthly',
        priority: 0.6,
      });
    }
  }

  if (includeWorkshop) {
    for (const kind of WIKI_ENTRY_KINDS) entries.push(...await workshopListEntries(baseUrl, kind));
  }

  return entries;
}
