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
import { DEFAULT_LOCALE, SUPPORTED_LOCALES } from '@daoyuan/i18n/core';
import { localeAlternates } from '@daoyuan/i18n/routing';
import { fortuneIndexPath } from '@/features/fortune/routes';
import { resolveMetadataBaseUrl } from '@/platform/publishing/server/site-url';
import {
  loadPublishedVersionKeys,
  wikiCatalogSource,
  wikiWorkshopDatasets,
} from '@/platform/catalog';

const LEGAL_DOCUMENT_LAST_MODIFIED = new Date(
  `${DAOYUAN_WIKI_LEGAL_EFFECTIVE_DATE}T00:00:00+08:00`,
);

type SitemapFields = Omit<MetadataRoute.Sitemap[number], 'url' | 'alternates'>;

/**
 * One page in every locale: an entry per language address, each naming all of
 * them (English as `x-default`) as `hreflang` alternates, so a crawler finds
 * the Chinese pages and pairs them with their English originals.
 */
function localizedEntries(baseUrl: string, pathname: string, fields: SitemapFields): MetadataRoute.Sitemap {
  const { languages: paths } = localeAlternates(pathname, DEFAULT_LOCALE);
  const languages = Object.fromEntries(
    Object.entries(paths).map(([language, path]) => [language, `${baseUrl}${path}`]),
  ) as Record<keyof typeof paths, string>;
  return SUPPORTED_LOCALES.map((locale) => ({ url: languages[locale], ...fields, alternates: { languages } }));
}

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
    ...localizedEntries(baseUrl, workshopListPath(kind), { changeFrequency: 'daily', priority: 0.7 }),
    ...entries.flatMap(({ id }) => localizedEntries(baseUrl, workshopEntryPath(kind, id), {
      changeFrequency: 'monthly',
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

  const entries: MetadataRoute.Sitemap = [];

  // `/` only redirects to a version, so the sitemap starts at the versions.
  entries.push(...localizedEntries(baseUrl, DAOYUAN_WIKI_LEGAL_DOCUMENT.href, {
    lastModified: LEGAL_DOCUMENT_LAST_MODIFIED,
    changeFrequency: 'yearly',
    priority: 0.3,
  }));

  for (const { version, generatedAt } of versionInfo) {
    entries.push(...localizedEntries(baseUrl, `/${version}`, {
      lastModified: generatedAt,
      changeFrequency: 'weekly',
      priority: 0.8,
    }));
  }

  for (const { version, generatedAt } of versionInfo) {
    entries.push(...localizedEntries(baseUrl, fortuneIndexPath(version), {
      lastModified: generatedAt,
      changeFrequency: 'monthly',
      priority: 0.6,
    }));
  }

  for (const { version } of versionInfo) {
    const loreIndex = await wikiCatalogSource.loadLoreIndex(version);
    const loreGeneratedAt = new Date(loreIndex.generatedAt);

    entries.push(...localizedEntries(baseUrl, loreIndexPath(version), {
      lastModified: loreGeneratedAt,
      changeFrequency: 'weekly',
      priority: 0.7,
    }));

    for (const category of LORE_CATEGORIES) {
      if (loreIndex.stats.byCategory[category] <= 0) continue;
      entries.push(...localizedEntries(baseUrl, loreCategoryPath(version, category), {
        lastModified: loreGeneratedAt,
        changeFrequency: 'monthly',
        priority: 0.55,
      }));
    }

    for (const entry of loreIndex.entries) {
      entries.push(...localizedEntries(baseUrl, loreEntryPath(version, entry), {
        lastModified: loreGeneratedAt,
        changeFrequency: 'monthly',
        priority: 0.5,
      }));
    }
  }

  for (const { version, generatedAt, characters } of versionInfo) {
    for (const { name } of characters) {
      entries.push(...localizedEntries(baseUrl, characterPath(version, name), {
        lastModified: generatedAt,
        changeFrequency: 'monthly',
        priority: 0.6,
      }));
    }
  }

  if (includeWorkshop) {
    for (const kind of WIKI_ENTRY_KINDS) entries.push(...await workshopListEntries(baseUrl, kind));
  }

  return entries;
}
