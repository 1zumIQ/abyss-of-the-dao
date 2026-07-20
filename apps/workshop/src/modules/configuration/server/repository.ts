import 'server-only';

import type { WorkshopConfigurationListCursorPositionV1 } from '@/modules/configuration/domain';

export type WorkshopConfigurationStoredRecord = Readonly<{
  configurationId: string;
  ownerProfileId: string;
  revision: number;
  coreVersion: string;
  cardManifestHash: string;
  rootIntentEnvelope: unknown;
  rootIntentHash: string;
  rootIntentBytes: number;
  lastValidClosureEnvelope: unknown;
  closureHash: string;
  closureBytes: number;
  catalogHash: string;
  enabledComponentCount: number;
  activePackageCount: number;
  createdAt: Date;
  updatedAt: Date;
}>;

export type WorkshopConfigurationWriteRecord = Omit<
  WorkshopConfigurationStoredRecord,
  'createdAt' | 'updatedAt'
>;

export type WorkshopConfigurationSummaryRecord = Pick<
  WorkshopConfigurationStoredRecord,
  | 'configurationId'
  | 'revision'
  | 'coreVersion'
  | 'cardManifestHash'
  | 'enabledComponentCount'
  | 'activePackageCount'
  | 'createdAt'
  | 'updatedAt'
>;

export type WorkshopConfigurationReplacement = Omit<
  WorkshopConfigurationWriteRecord,
  'configurationId' | 'ownerProfileId' | 'revision'
>;

export type WorkshopConfigurationOwnedUsage = Readonly<{
  activeConfigurationCount: number;
  persistedEnvelopeBytes: number;
}>;

export type WorkshopConfigurationListPage = Readonly<{
  records: readonly WorkshopConfigurationSummaryRecord[];
  nextPosition: WorkshopConfigurationListCursorPositionV1 | null;
}>;

export type WorkshopConfigurationRepository<Transaction> = Readonly<{
  listOwnedPage: (
    transaction: Transaction,
    ownerProfileId: string,
    input: Readonly<{
      after: WorkshopConfigurationListCursorPositionV1 | null;
      limit: number;
    }>,
  ) => Promise<WorkshopConfigurationListPage>;
  readOwnedUsage: (
    transaction: Transaction,
    ownerProfileId: string,
  ) => Promise<WorkshopConfigurationOwnedUsage>;
  findOwned: (
    transaction: Transaction,
    ownerProfileId: string,
    configurationId: string,
  ) => Promise<WorkshopConfigurationStoredRecord | null>;
  insert: (
    transaction: Transaction,
    record: WorkshopConfigurationWriteRecord,
  ) => Promise<WorkshopConfigurationStoredRecord>;
  replaceIfRevision: (
    transaction: Transaction,
    input: Readonly<{
      ownerProfileId: string;
      configurationId: string;
      expectedRevision: number;
      replacement: WorkshopConfigurationReplacement;
    }>,
  ) => Promise<WorkshopConfigurationStoredRecord | null>;
  deleteIfRevision: (
    transaction: Transaction,
    input: Readonly<{
      ownerProfileId: string;
      configurationId: string;
      expectedRevision: number;
    }>,
  ) => Promise<boolean>;
}>;
