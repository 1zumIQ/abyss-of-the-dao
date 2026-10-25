import type { DatasetFortuneIndex } from '@daoyuan/data/artifacts';
import type { VersionKey } from '@daoyuan/content/versioning';

type DatasetFortuneRecord = DatasetFortuneIndex['fortunes'][number];

export type FortuneSummaryRecord = Pick<
  DatasetFortuneRecord,
  'id' | 'category' | 'categoryLabel' | 'name'
>;

export type FortuneSummaryData = {
  sourceVersion: VersionKey;
  generatedAt: DatasetFortuneIndex['generatedAt'];
  descriptionsRevision: string;
  stats: DatasetFortuneIndex['stats'];
  categories: DatasetFortuneIndex['categories'];
  fortunes: FortuneSummaryRecord[];
};
