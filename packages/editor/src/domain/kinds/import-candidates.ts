import { z } from 'zod';

import {
  workshopEntryKindsAt,
  type WorkshopEntryContentVersion,
  type WorkshopEntryKindAt,
} from '@daoyuan/domain/entry-content';
import {
  draftRegexEntrySchemaV1,
  draftScriptEntrySchemaV1,
  draftWorldbookEntrySchemaV1,
} from '@daoyuan/domain/entry-content/draft-content';

/**
 * Tavern JSON import candidates, one per kind Tavern JSON yields. A candidate
 * keeps the native source identity apart from its body, so the import assigns
 * Workshop identities only when it creates the Draft entries.
 */
export const worldbookImportCandidateSchemaV1 = z.strictObject({
  type: z.literal('worldbook'),
  sourceId: draftWorldbookEntrySchemaV1.shape.id,
  content: z.strictObject({
    worldbook: draftWorldbookEntrySchemaV1.omit({ id: true }),
  }),
});

export const regexImportCandidateSchemaV1 = z.strictObject({
  type: z.literal('regex'),
  sourceId: draftRegexEntrySchemaV1.shape.id.nullable(),
  content: draftRegexEntrySchemaV1.omit({ id: true }),
});

/**
 * One native Tavern Helper script. Its host ID is not part of the candidate:
 * it is a locator, never a Workshop identity or ownership proof.
 */
export const scriptImportCandidateSchemaV1 = z.strictObject({
  type: z.literal('script'),
  content: draftScriptEntrySchemaV1,
});

const IMPORT_CANDIDATES = Object.freeze({
  worldbook: worldbookImportCandidateSchemaV1,
  regex: regexImportCandidateSchemaV1,
  script: scriptImportCandidateSchemaV1,
});
type ImportCandidates = typeof IMPORT_CANDIDATES;
type ImportCandidateAt<V extends WorkshopEntryContentVersion> =
  ImportCandidates[WorkshopEntryKindAt<V> & keyof ImportCandidates];

/** Import candidates of the kinds of one entry-content version that Tavern JSON yields. */
export function editorImportCandidateSchemaAt<V extends WorkshopEntryContentVersion>(
  version: V,
): z.ZodDiscriminatedUnion<ImportCandidateAt<V>[], 'type'> {
  const options = workshopEntryKindsAt(version).flatMap((kind) => (
    kind in IMPORT_CANDIDATES ? [IMPORT_CANDIDATES[kind as keyof ImportCandidates]] : []
  ));
  return z.discriminatedUnion('type', options as [ImportCandidateAt<V>, ...ImportCandidateAt<V>[]]);
}

export type EditorImportCandidate =
  | z.infer<typeof worldbookImportCandidateSchemaV1>
  | z.infer<typeof regexImportCandidateSchemaV1>
  | z.infer<typeof scriptImportCandidateSchemaV1>;
