import type { z } from 'zod';
import type { ConcreteVersionKey } from '@daoyuan/content/versioning';
import type { fortuneCatalogSchema } from './contracts';

export * from './fortune';

export type FortuneData = z.output<typeof fortuneCatalogSchema> & {
  schemaVersion: 1;
  sourceVersion: ConcreteVersionKey;
  generatedAt: string;
};

export type FortuneRecord = FortuneData['fortunes'][number];
export type FortuneCategorySummary = FortuneData['categories'][number];
