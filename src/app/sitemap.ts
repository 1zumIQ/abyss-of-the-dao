import type { MetadataRoute } from 'next';
import { CONCRETE_VERSION_KEYS } from '../config/versions';
import { getAllCharacterRouteParams } from '../server/character-data';
import { loadDatasetIndex } from '../server/dataset';
import { resolveMetadataBaseUrl } from '../config/site';

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const baseUrl = resolveMetadataBaseUrl().origin;

  // 1. Fetch index details for all versions to get lastModified (generatedAt)
  const versionInfo = await Promise.all(
    CONCRETE_VERSION_KEYS.map(async (version) => {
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

  // 3. Add version indices (e.g. /v51)
  for (const { version, generatedAt } of versionInfo) {
    entries.push({
      url: `${baseUrl}/${version}`,
      lastModified: generatedAt,
      changeFrequency: 'weekly',
      priority: 0.8,
    });
  }

  // 4. Add dynamic character pages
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
