import 'server-only';

import type { z } from 'zod';

import {
  WORKSHOP_AUTHORING_ENTRY_LIST_SCHEMA_VERSION,
  WORKSHOP_AUTHORING_ENTRY_READ_SCHEMA_VERSION,
} from '@daoyuan/editor/authoring/domain';
import {
  workshopDraftEntryLocatorSchema,
  workshopDraftLocatorSchema,
  workshopDraftStyleLocatorSchema,
  type WorkshopDraftLocator,
} from '@daoyuan/editor/domain/contracts';
import type { WorkshopActor } from '@daoyuan/workshop-governance/identity/domain';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';

import {
  readAuthoringAssets,
  readAuthoringEditorBasic,
  readAuthoringEditorRelations,
  readAuthoringEntry,
  type DraftEntryResolver,
  readAuthoringEntryList,
  readAuthoringOpeningPresets,
  readAuthoringReadme,
  readAuthoringStyle,
  readAuthoringStyleList,
} from './section-read-query';

/**
 * One Draft section read as an HTTP route serves it: the route parameters
 * (its locator), the operation name failures report, the query, and its
 * response: the read model the query already validated, under the section
 * name its size failure reports, in the read model's own envelope version
 * or else the authoring envelope's.
 */
export type WorkshopDraftSectionRead<Locator = unknown, Result = unknown> = Readonly<{
  parametersSchema: z.ZodType<Locator>;
  operation: string;
  section: string;
  schemaVersion?: number;
  read(
    transaction: WorkshopDatabaseTransaction,
    actor: WorkshopActor,
    locator: Locator,
    resolve?: DraftEntryResolver,
  ): Promise<Result | (() => Promise<Result>) | null>;
}>;

/** The Draft section reads, keyed by section. */
export const workshopDraftSectionReads = {
  basic: {
    parametersSchema: workshopDraftLocatorSchema,
    operation: 'get_editor_basic',
    read: (transaction, actor, { draftId }: WorkshopDraftLocator) => readAuthoringEditorBasic(transaction, actor, draftId),
    section: 'basic information',
  },
  relations: {
    parametersSchema: workshopDraftLocatorSchema,
    operation: 'get_editor_relations',
    read: (transaction, actor, { draftId }: WorkshopDraftLocator) => readAuthoringEditorRelations(transaction, actor, draftId),
    section: 'relations',
  },
  entries: {
    parametersSchema: workshopDraftLocatorSchema,
    operation: 'get_entry_list',
    read: (transaction, actor, { draftId }: WorkshopDraftLocator) => readAuthoringEntryList(transaction, actor, draftId),
    section: 'entry list',
    schemaVersion: WORKSHOP_AUTHORING_ENTRY_LIST_SCHEMA_VERSION,
  },
  entry: {
    parametersSchema: workshopDraftEntryLocatorSchema,
    operation: 'get_entry',
    read: readAuthoringEntry,
    section: 'entry',
    schemaVersion: WORKSHOP_AUTHORING_ENTRY_READ_SCHEMA_VERSION,
  },
  readme: {
    parametersSchema: workshopDraftLocatorSchema,
    operation: 'get_readme',
    read: (transaction, actor, { draftId }: WorkshopDraftLocator) => readAuthoringReadme(transaction, actor, draftId),
    section: 'README',
  },
  openingPresets: {
    parametersSchema: workshopDraftLocatorSchema,
    operation: 'get_opening_presets',
    read: (transaction, actor, { draftId }: WorkshopDraftLocator) => readAuthoringOpeningPresets(transaction, actor, draftId),
    section: 'opening presets',
  },
  styles: {
    parametersSchema: workshopDraftLocatorSchema,
    operation: 'get_style_list',
    read: (transaction, actor, { draftId }: WorkshopDraftLocator) => readAuthoringStyleList(transaction, actor, draftId),
    section: 'style list',
  },
  style: {
    parametersSchema: workshopDraftStyleLocatorSchema,
    operation: 'get_style',
    read: readAuthoringStyle,
    section: 'CSS file',
  },
  assets: {
    parametersSchema: workshopDraftLocatorSchema,
    operation: 'get_assets',
    read: (transaction, actor, { draftId }: WorkshopDraftLocator) => readAuthoringAssets(transaction, actor, draftId),
    section: 'assets',
  },
} as const satisfies Readonly<Record<string, WorkshopDraftSectionRead>>;
