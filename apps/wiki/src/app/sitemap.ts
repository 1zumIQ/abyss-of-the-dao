import type { MetadataRoute } from 'next';
import {
  DAOYUAN_WIKI_LEGAL_DOCUMENTS,
  DAOYUAN_WIKI_LEGAL_EFFECTIVE_DATE,
} from '@daoyuan/auth/contracts';
import { PUBLISHED_VERSION_KEYS } from '@daoyuan/catalog/versioning';
import { getAllCharacterRouteParams } from '@/modules/catalog/character/query';
import { LORE_CATEGORIES } from '@daoyuan/catalog/lore/domain';
import { loreCategoryPath, loreEntryPath, loreIndexPath } from '@daoyuan/catalog/lore/routes';
import {
  loadDatasetIndex,
  loadLoreIndex,
} from '@daoyuan/catalog-data/server';
import { resolveMetadataBaseUrl } from '@/modules/catalog/publishing/server/site-url';

const LEGAL_DOCUMENT_LAST_MODIFIED = new Date(
  `${DAOYUAN_WIKI_LEGAL_EFFECTIVE_DATE}T00:00:00+08:00`,
);

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const baseUrl = resolveMetadataBaseUrl().origin;

  // 1. Fetch index details for all versions to get lastModified (generatedAt)
  const versionInfo = await Promise.all(
    PUBLISHED_VERSION_KEYS.map(async (version) => {
      const index = await loadDatasetIndex(version);
      return {
        version,
        generatedAt: new Date(index.generatedAt),
      };
    })
  );

  // Find the latest generatedAt date among all versions for the root path
  const latestGeneratedAt = versionInfo.reduce(
    (latest, current) => (current.generatedAt > latest ? current.generatedAt : latest),
    new Date(0)
  );

  const entries: MetadataRoute.Sitemap = [];

  // 2. Add root/homepage
  entries.push({
    url: `${baseUrl}/`,
    lastModified: latestGeneratedAt,
    changeFrequency: 'daily',
    priority: 1.0,
  });

  for (const document of DAOYUAN_WIKI_LEGAL_DOCUMENTS) {
    entries.push({
      url: `${baseUrl}${document.href}`,
      lastModified: LEGAL_DOCUMENT_LAST_MODIFIED,
      changeFrequency: 'yearly',
      priority: 0.3,
    });
  }

  // 3. Add version indices (e.g. /v51)
  for (const { version, generatedAt } of versionInfo) {
    entries.push({
      url: `${baseUrl}/${version}`,
      lastModified: generatedAt,
      changeFrequency: 'weekly',
      priority: 0.8,
    });
  }

  // 4. Add lore index, category, and entry pages
  for (const { version } of versionInfo) {
    const loreIndex = await loadLoreIndex(version);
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

  // 5. Add dynamic character pages
  const characterParams = await getAllCharacterRouteParams();
  for (const p of characterParams) {
    const versionDt = versionInfo.find((v) => v.version === p.version);
    entries.push({
      url: `${baseUrl}/${p.version}/characters/${encodeURIComponent(p.name)}`,
      lastModified: versionDt ? versionDt.generatedAt : new Date(),
      changeFrequency: 'monthly',
      priority: 0.6,
    });
  }

  return entries;
}
