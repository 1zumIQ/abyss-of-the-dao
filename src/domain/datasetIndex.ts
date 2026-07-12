import type { ConcreteVersionKey } from '../config/versions';
import type { CharacterData, CharacterRecord } from './character';

export const DATASET_INDEX_SCHEMA_VERSION = 2 as const;

export type DatasetIndex = {
  schemaVersion: typeof DATASET_INDEX_SCHEMA_VERSION;
  sourceVersion: ConcreteVersionKey;
  generatedAt: string;
  stats: CharacterData['stats'];
  characters: Array<{
    id: number;
    name: string;
    aliases: string[];
    realmTier: CharacterRecord['realmTier'];
  }>;
};
