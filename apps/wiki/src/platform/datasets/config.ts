import { z } from 'zod';

const WIKI_DATASET_SOURCE_VARIABLE = 'DAOYUAN_WIKI_DATASET_SOURCE' as const;

const wikiDatasetSourceSchema = z.enum(['assets', 'kv']).default('assets');

/**
 * Where this deployment reads its catalog: `assets`, the generated catalog
 * compiled into the deployment (the default), or `kv`, the Wiki Datasets
 * published to the `WIKI_DATASETS` namespace.
 *
 * Temporary: the switch exists for exactly one Production release, so
 * Production can keep assets until its Datasets are published and can roll
 * back by configuration. The follow-up that removes the asset loaders and
 * their generated inputs removes this switch with them.
 */
export type WikiDatasetSource = z.infer<typeof wikiDatasetSourceSchema>;

export type WikiDatasetSourceConfig = Readonly<{
  source: WikiDatasetSource | null;
  invalidVariables: readonly (typeof WIKI_DATASET_SOURCE_VARIABLE)[];
}>;

export function parseWikiDatasetSourceConfig(
  env: Readonly<Record<string, string | undefined>>,
): WikiDatasetSourceConfig {
  const source = wikiDatasetSourceSchema.safeParse(env[WIKI_DATASET_SOURCE_VARIABLE]);
  return source.success
    ? { source: source.data, invalidVariables: [] }
    : { source: null, invalidVariables: [WIKI_DATASET_SOURCE_VARIABLE] };
}
