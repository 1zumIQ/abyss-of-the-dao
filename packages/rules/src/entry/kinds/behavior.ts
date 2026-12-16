import type { z } from 'zod';

import type {
  WorkshopDraftAddedEntry,
  WorkshopEntryContentVersion,
  workshopPublishedEntrySchemaAt,
} from '@daoyuan/domain/entry-content';
import type { WorkshopEntryKind } from '@daoyuan/domain/entry-content/kinds';
import type { WorkshopDymodTavernProjectionFacts } from '@daoyuan/rules/tavern-projection';

import type { ScriptCodeTextRange } from './script-code';

export type AuthoringEntryFinding = Readonly<{
  code: string;
  message: string;
  path: readonly (string | number)[];
  schemaIssue?: z.core.$ZodIssue;
  /** Position inside the text field at `path`, for code findings. */
  textRange?: ScriptCodeTextRange;
}>;

type PublishedDocument = z.output<ReturnType<typeof workshopPublishedEntrySchemaAt>>;

/**
 * The entries the per-kind hooks judge: additions, which carry their own body.
 * A replacement has no body; its patched result is judged as the addition
 * `patchedResultAsAddition` presents.
 */
export type RulesDraftEntry<Kind extends WorkshopEntryKind> = Extract<WorkshopDraftAddedEntry, { type: Kind }>;

/** One signed entry document, checked against its manifest index entry. */
type RulesSignedEntryDocument =
  | Readonly<{ success: false; issues: readonly z.core.$ZodIssue[] }>
  | Readonly<{
      success: true;
      defaultEnabled: boolean;
      /** The platform-managed local ID, unique within a release; null when the body has none. */
      localId: number | string | null;
      imageUrls: readonly string[];
    }>;

/** Each kind projects the same facts after either its public parser or archive decoder admits the body. */
export function signedDocumentFacts<Document extends PublishedDocument>(
  schemaAt: (version: WorkshopEntryContentVersion) => z.ZodType<Document>,
  describe: (document: Document) => Omit<Extract<RulesSignedEntryDocument, { success: true }>, 'success'>,
) {
  return {
    parse(document: unknown, version: WorkshopEntryContentVersion): RulesSignedEntryDocument {
      const parsed = schemaAt(version).safeParse(document);
      return parsed.success ? { success: true, ...describe(parsed.data) } : { success: false, issues: parsed.error.issues };
    },
    fromDecoded(document: PublishedDocument): RulesSignedEntryDocument {
      // The archive selected the document schema with this same signed index kind.
      return { success: true, ...describe(document as Document) };
    },
  };
}

/**
 * What Rules checks differently per entry kind. Hooks a kind does not define
 * produce no findings for it.
 */
export type RulesEntryKind<Kind extends WorkshopEntryKind> = Readonly<{
  /** Validates an authoring body against its released schema. */
  parseContent(content: unknown): z.ZodSafeParseResult<unknown>;
  /** Tavern projections whose installability gates the entry, with their content scope. */
  tavernProjections(entry: RulesDraftEntry<Kind>): readonly Readonly<{
    input: WorkshopDymodTavernProjectionFacts;
    scope: readonly string[];
  }>[];
  signedDocument: Readonly<{
    parse(document: unknown, version: WorkshopEntryContentVersion): RulesSignedEntryDocument;
    fromDecoded(document: PublishedDocument): RulesSignedEntryDocument;
    localIdIssue: Readonly<{ path: readonly string[]; message: string }> | null;
    defaultEnabledMessage: string;
  }>;
  nameFindings?(entry: RulesDraftEntry<Kind>): readonly AuthoringEntryFinding[];
  authoringFindings?(entry: RulesDraftEntry<Kind>): readonly AuthoringEntryFinding[];
  codeFindings?(entry: RulesDraftEntry<Kind>): readonly AuthoringEntryFinding[];
  recursionFindings?(entry: RulesDraftEntry<Kind>): readonly AuthoringEntryFinding[];
  /** Whether an entry of this kind takes part in the Workshop character pool. */
  requiresCharacterInjection?(entry: RulesDraftEntry<Kind>): boolean;
  /**
   * The addition the content rules judge for a replacement's patched result
   * (or its target's original). The result has already passed the kind's
   * patched-content schema, whose resource forms differ from an authored
   * addition's; the hooks above judge only the remaining fields.
   */
  patchedResultAsAddition(content: unknown): RulesDraftEntry<Kind>;
}>;
