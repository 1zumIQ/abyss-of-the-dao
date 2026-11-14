import 'server-only';

import type { z } from 'zod';

import {
  workshopAuthoringAssetsReadModelSchemaV1,
  workshopAuthoringEditorBasicSchemaV1,
  workshopAuthoringEditorRelationsSchemaV1,
  workshopAuthoringEntryListCodec,
  workshopAuthoringEntryReadModelCodec,
  workshopAuthoringOpeningPresetsReadModelSchemaV1,
  workshopAuthoringReadmeReadModelSchemaV1,
  workshopAuthoringStyleListSchemaV1,
  workshopAuthoringStyleReadModelSchemaV1,
} from '@daoyuan/editor/authoring/domain/editor-read-model';
import {
  workshopDraftEntryLocatorSchema,
  workshopDraftLocatorSchema,
  workshopDraftStyleLocatorSchema,
  type WorkshopDraftLocator,
} from '@daoyuan/editor/domain/contracts';
import type { WorkshopActor } from '@daoyuan/workshop-governance/identity/domain/contracts';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';

import {
  readAuthoringAssets,
  readAuthoringEditorBasic,
  readAuthoringEditorRelations,
  readAuthoringEntry,
  readAuthoringEntryList,
  readAuthoringOpeningPresets,
  readAuthoringReadme,
  readAuthoringStyle,
  readAuthoringStyleList,
} from './section-read-query';

/**
 * One Draft section read as an HTTP route serves it: the route parameters
 * (its locator), the operation name failures report, the query and its
 * response, either data in the authoring envelope or the read model's own
 * versioned envelope.
 */
export type WorkshopDraftSectionRead<Locator = unknown, Result = unknown> = Readonly<{
  parametersSchema: z.ZodType<Locator>;
  operation: string;
  read(
    transaction: WorkshopDatabaseTransaction,
    actor: WorkshopActor,
    locator: Locator,
  ): Promise<Result | null>;
}> & (
  | Readonly<{ dataSchema: z.ZodType<Result> }>
  | Readonly<{
    codec: Readonly<{
      currentSchema: z.ZodType<Readonly<{ schemaVersion: number; data: Result }>>;
      encode(data: Result): Readonly<{ schemaVersion: number; data: Result }>;
    }>;
  }>
);

/** The Draft section reads, keyed by section. */
export const workshopDraftSectionReads = {
  basic: {
    parametersSchema: workshopDraftLocatorSchema,
    operation: 'get_editor_basic',
    read: (transaction, actor, { draftId }: WorkshopDraftLocator) => readAuthoringEditorBasic(transaction, actor, draftId),
    dataSchema: workshopAuthoringEditorBasicSchemaV1,
  },
  relations: {
    parametersSchema: workshopDraftLocatorSchema,
    operation: 'get_editor_relations',
    read: (transaction, actor, { draftId }: WorkshopDraftLocator) => readAuthoringEditorRelations(transaction, actor, draftId),
    dataSchema: workshopAuthoringEditorRelationsSchemaV1,
  },
  entries: {
    parametersSchema: workshopDraftLocatorSchema,
    operation: 'get_entry_list',
    read: (transaction, actor, { draftId }: WorkshopDraftLocator) => readAuthoringEntryList(transaction, actor, draftId),
    codec: workshopAuthoringEntryListCodec,
  },
  entry: {
    parametersSchema: workshopDraftEntryLocatorSchema,
    operation: 'get_entry',
    read: readAuthoringEntry,
    codec: workshopAuthoringEntryReadModelCodec,
  },
  readme: {
    parametersSchema: workshopDraftLocatorSchema,
    operation: 'get_readme',
    read: (transaction, actor, { draftId }: WorkshopDraftLocator) => readAuthoringReadme(transaction, actor, draftId),
    dataSchema: workshopAuthoringReadmeReadModelSchemaV1,
  },
  openingPresets: {
    parametersSchema: workshopDraftLocatorSchema,
    operation: 'get_opening_presets',
    read: (transaction, actor, { draftId }: WorkshopDraftLocator) => readAuthoringOpeningPresets(transaction, actor, draftId),
    dataSchema: workshopAuthoringOpeningPresetsReadModelSchemaV1,
  },
  styles: {
    parametersSchema: workshopDraftLocatorSchema,
    operation: 'get_style_list',
    read: (transaction, actor, { draftId }: WorkshopDraftLocator) => readAuthoringStyleList(transaction, actor, draftId),
    dataSchema: workshopAuthoringStyleListSchemaV1,
  },
  style: {
    parametersSchema: workshopDraftStyleLocatorSchema,
    operation: 'get_style',
    read: readAuthoringStyle,
    dataSchema: workshopAuthoringStyleReadModelSchemaV1,
  },
  assets: {
    parametersSchema: workshopDraftLocatorSchema,
    operation: 'get_assets',
    read: (transaction, actor, { draftId }: WorkshopDraftLocator) => readAuthoringAssets(transaction, actor, draftId),
    dataSchema: workshopAuthoringAssetsReadModelSchemaV1,
  },
} as const satisfies Readonly<Record<string, WorkshopDraftSectionRead>>;
