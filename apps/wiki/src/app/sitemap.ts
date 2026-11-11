import type { MetadataRoute } from 'next';
import {
  DAOYUAN_WIKI_LEGAL_DOCUMENT,
  DAOYUAN_WIKI_LEGAL_EFFECTIVE_DATE,
} from '@daoyuan/auth/contracts';
import { LORE_CATEGORIES } from '@daoyuan/content/lore/domain';
import { loreCategoryPath, loreEntryPath, loreIndexPath } from '@daoyuan/content/lore/routes';
import {
  workshopEntryPath,
  workshopPackageLoreCategoryPath,
  workshopPackageLorePath,
  workshopPackagePath,
} from '@daoyuan/content/wiki-dataset/routes';
import { resolveMetadataBaseUrl } from '@/platform/publishing/server/site-url';
import {
  loadPublishedVersionKeys,
  wikiCatalog,
  wikiCatalogSource,
  wikiWorkshopDatasets,
  type WorkshopPackage,
} from '@/platform/catalog';

const LEGAL_DOCUMENT_LAST_MODIFIED = new Date(
  `${DAOYUAN_WIKI_LEGAL_EFFECTIVE_DATE}T00:00:00+08:00`,
);

// Catalog content: finite revalidation, see "KV consistency and ISR" in
// docs/architecture/wiki-datasets-and-workshop-publishing.md.
export const revalidate = 300;

/**
 * A Workshop Dataset's pages from its manifest: the package gallery, the Lore
 * list and categories when it has Lore, and every entry. Manifests carry no
 * publication time, so the entries name none.
 */
function workshopPackageEntries(baseUrl: string, workshopPackage: WorkshopPackage): MetadataRoute.Sitemap {
  const { packageId } = workshopPackage;
  const entries: MetadataRoute.Sitemap = [
    { url: `${baseUrl}${workshopPackagePath(packageId)}`, changeFrequency: 'weekly', priority: 0.7 },
  ];
  if (workshopPackage.lore.length > 0) {
    entries.push({ url: `${baseUrl}${workshopPackageLorePath(packageId)}`, changeFrequency: 'weekly', priority: 0.6 });
    for (const { category } of workshopPackage.loreCategories) {
      entries.push({
        url: `${baseUrl}${workshopPackageLoreCategoryPath(packageId, category)}`,
        changeFrequency: 'monthly',
        priority: 0.5,
      });
    }
  }
  for (const entry of workshopPackage.dataset.entries) {
    entries.push({
      url: `${baseUrl}${workshopEntryPath(entry.kind, entry.id)}`,
      changeFrequency: 'monthly',
      priority: entry.kind === 'character' ? 0.55 : 0.45,
    });
  }
  return entries;
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const baseUrl = resolveMetadataBaseUrl().origin;

  // 1. Fetch index details for all versions to get lastModified (generatedAt)
  const versionInfo = await Promise.all(
    (await loadPublishedVersionKeys()).map(async (version) => {
      const index = await wikiCatalogSource.loadDatasetIndex(version);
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

  entries.push({
    url: `${baseUrl}${DAOYUAN_WIKI_LEGAL_DOCUMENT.href}`,
    lastModified: LEGAL_DOCUMENT_LAST_MODIFIED,
    changeFrequency: 'yearly',
    priority: 0.3,
  });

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

  // 5. Add dynamic character pages
  const characterParams = await wikiCatalog.getAllCharacterRouteParams();
  for (const p of characterParams) {
    const versionDt = versionInfo.find((v) => v.version === p.version);
    entries.push({
      url: `${baseUrl}/${p.version}/characters/${encodeURIComponent(p.name)}`,
      lastModified: versionDt ? versionDt.generatedAt : new Date(),
      changeFrequency: 'monthly',
      priority: 0.6,
    });
  }

  // 6. Published Workshop Datasets; none on deployment assets.
  for (const workshopPackage of await wikiWorkshopDatasets.list()) {
    entries.push(...workshopPackageEntries(baseUrl, workshopPackage));
  }

  return entries;
}
