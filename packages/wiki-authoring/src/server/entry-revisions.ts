import 'server-only';

import { and, eq, isNull, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { ZodError } from 'zod';

import type { ManagedImage } from '@daoyuan/content/images';
import { normalizeWikiCharacterFacets } from '@daoyuan/content/wiki-dataset/character-facets';
import type { WikiEntryContent } from '@daoyuan/content/wiki-dataset/entry-content';
import {
  wikiEntryDocumentCodec,
  type WikiEntryCitation,
  type WikiEntryDocument,
} from '@daoyuan/content/wiki-dataset';
import { workshopWikiEntryId } from '@daoyuan/content/wiki-dataset/identity';
import type { WikiEntryKind } from '@daoyuan/content/wiki-dataset/identity';
import type { WorkshopDatabase, WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import { workshopEntryWikiKind } from '@daoyuan/domain/entry-content/facts';
import {
  wikiEntries,
  wikiEntryRevisions,
  wikiGenerationRunEntries,
  wikiGenerationRuns,
  workshopPackageEntryIdentities,
  workshopPackageReleaseEntries,
  workshopPackageReleases,
} from '@daoyuan/database/workshop/schema';
import type { ReadonlyData } from '@daoyuan/schema/deep-freeze';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { inTransaction, portStep } from '@daoyuan/effect-kit/ports';

import { wikiGenerationOperationId } from '../generation-operation-id';
import { settleWikiGenerationEntries } from './generation-runs';
import {
  automaticWikiSelectionRefusal,
  readWikiEntryGenerationSource,
  wikiDocumentedReleaseEntries,
  wikiEntryContentEquals,
  type WikiGeneratedResultSupersession,
} from './release-source';

/**
 * Revision operations on a Workshop entry's Wiki document: the human save,
 * restore, hide and republish, and the selection of a generated document.
 * Each one is a single transaction that inserts the revision and selects it
 * as the entry's head. A human operation selects only while the head is still
 * the one the editor read; a generated document selects under the automatic
 * rule. The caller learns the outcome from the transaction and starts
 * publication after a selection.
 * See docs/architecture/wiki-datasets-and-workshop-publishing.md, "Selection"
 * and "Revisions, editing and provenance".
 */

/** A revision without its document. */
export type WikiEntryRevision = Readonly<Pick<
  typeof wikiEntryRevisions.$inferSelect,
  keyof typeof wikiEntryRevisionColumns
>>;

export type WikiRevisionRejection =
  /** The operation ID already names a revision of another entry. */
  | 'operation_reused'
  /** The entry has no revision and the request names no source to start from. */
  | 'source_required'
  /** The source release is yanked or does not contain the entry as a character or Worldbook entry. */
  | 'source_unusable'
  /** A character document for a Worldbook entry, or the reverse. */
  | 'kind_mismatch'
  | 'document_invalid'
  /** Hiding a hidden entry or republishing a listed one. */
  | 'visibility_unchanged';

/**
 * `selected` committed the revision as head, or found the revision this
 * operation ID committed earlier. Every other outcome wrote nothing.
 */
export type WikiRevisionOutcome =
  | Readonly<{ status: 'selected'; revision: WikiEntryRevision }>
  /** The head is not the base the caller read. */
  | Readonly<{ status: 'conflict'; headRevisionId: string | null }>
  /** No such entry, or no such revision of it to restore. */
  | Readonly<{ status: 'not_found' }>
  | Readonly<{ status: 'rejected'; reason: WikiRevisionRejection }>;

export type WikiRevisionOperation = Readonly<{
  /** Becomes the revision ID. A retry repeats it; a new intentional action uses a new one. */
  operationId: string;
  entryId: string;
  /** The head revision the caller read, or null when it read none. */
  base: string | null;
  actorProfileId: string;
}>;

/**
 * What selecting a generated document can come to. `superseded` wrote
 * nothing: the automatic rule left the head in place, and the result is
 * discarded rather than kept as history.
 */
export type WikiGeneratedRevisionOutcome =
  | Extract<WikiRevisionOutcome, Readonly<{ status: 'selected' | 'not_found' | 'rejected' }>>
  | Readonly<{ status: 'superseded'; reason: WikiGeneratedResultSupersession }>;

/** A generated selection states no base: the automatic rule decides against whatever head it finds. */
const ANY_HEAD = Symbol('any head');

type Selection = Readonly<{
  operationId: string;
  entryId: string;
  base: string | null | typeof ANY_HEAD;
  /** Null for an automatic run. */
  actorProfileId: string | null;
}>;

/** The release and prepared images a first revision is written against. */
export type WikiEntryInitialSource = Readonly<{
  releaseId: string;
  images: readonly ManagedImage[];
}>;

type HeadRow = WikiEntryRevision & Readonly<{ document: unknown; sourceMaterialHash: string | null }>;
/** What an operation decides of its revision; it names the source and author whatever they are. */
type NewRevision = Readonly<
  Pick<
    typeof wikiEntryRevisions.$inferSelect,
    | 'sourceReleaseId' | 'document' | 'visibility'
    | 'contentAuthor' | 'contentAuthorProfileId' | 'contentModel' | 'contentWritingRuleRevision'
  > & Partial<Pick<
    typeof wikiEntryRevisions.$inferSelect,
    /** What the Agent read of the entry, for Agent content; human content records none. */
    | 'sourceMaterialHash'
    /** Why an editor hid the entry; only a hide records one. */
    | 'visibilityReason'
  >>
>;
type Unselected = Exclude<WikiRevisionOutcome | WikiImageRefreshOutcome, { status: 'selected' }>;
type BuildRevision = (head: HeadRow | null, transaction: WorkshopDatabaseTransaction) => Effect.Effect<NewRevision, unknown>;

/** Rolls the transaction back and carries the outcome to the caller. */
class Unselectable extends Error {
  constructor(readonly outcome: Unselected, options?: ErrorOptions) {
    super(outcome.status, options);
  }
}

function reject(reason: WikiRevisionRejection): never {
  throw new Unselectable({ status: 'rejected', reason });
}

/** The columns of a revision without its document. */
export const wikiEntryRevisionColumns = {
  revisionId: wikiEntryRevisions.revisionId,
  entryId: wikiEntryRevisions.entryId,
  parentRevisionId: wikiEntryRevisions.parentRevisionId,
  sourceReleaseId: wikiEntryRevisions.sourceReleaseId,
  contentAuthor: wikiEntryRevisions.contentAuthor,
  contentAuthorProfileId: wikiEntryRevisions.contentAuthorProfileId,
  contentModel: wikiEntryRevisions.contentModel,
  contentWritingRuleRevision: wikiEntryRevisions.contentWritingRuleRevision,
  actorProfileId: wikiEntryRevisions.actorProfileId,
  visibility: wikiEntryRevisions.visibility,
  createdAt: wikiEntryRevisions.createdAt,
} as const;

function decodeDocument(revisionId: string, document: unknown): WikiEntryDocument {
  const decoded = wikiEntryDocumentCodec.safeDecode(document);
  if (!decoded.success) {
    throw new Error(`Wiki revision ${revisionId} holds an invalid document`, { cause: decoded.error });
  }
  return decoded.data.data;
}

/**
 * The text of a stored document. Facets are normalized here, the one place
 * every writer's content becomes a document, so the same value is stored the
 * same way whoever wrote it; empty extras are left out.
 */
function documentText(content: ReadonlyData<WikiEntryContent>) {
  if (content.kind === 'lore') return content;
  const { extras, ...text } = content;
  return {
    ...text,
    facets: normalizeWikiCharacterFacets(content.facets),
    ...(Object.keys(extras).length === 0 ? {} : { extras }),
  };
}

/**
 * The codec validates as it encodes, so the composed document is checked
 * once, here; a document it refuses is the caller's `document_invalid`.
 */
function encodeDocument(document: unknown): unknown {
  try {
    return wikiEntryDocumentCodec.encode(document as WikiEntryDocument);
  } catch (error) {
    if (error instanceof ZodError) reject('document_invalid');
    throw error;
  }
}

/**
 * Runs one selection. The entry's head row is locked first, so operations on
 * one entry are serial: the replay check, the base check and the head update
 * see the same head.
 */
function selectRevision<Outcome extends WikiRevisionOutcome | WikiImageRefreshOutcome = WikiRevisionOutcome>(
  database: WorkshopDatabase,
  operation: Selection,
  builder: BuildRevision | { prepare(transaction: WorkshopDatabaseTransaction): Effect.Effect<BuildRevision, unknown> },
): Effect.Effect<Outcome, unknown> {
  return inTransaction(database, (transaction) => Effect.gen(function* () {
    const [identity] = yield* portStep(() => transaction
      .select({ entryId: workshopPackageEntryIdentities.entryId })
      .from(workshopPackageEntryIdentities)
      .where(eq(workshopPackageEntryIdentities.entryId, operation.entryId)));
    if (identity === undefined) return yield* Effect.fail(new Unselectable({ status: 'not_found' }));

    yield* portStep(() => transaction.insert(wikiEntries).values({ entryId: operation.entryId }).onConflictDoNothing());
    const [entry] = yield* portStep(() => transaction
      .select({ headRevisionId: wikiEntries.headRevisionId })
      .from(wikiEntries)
      .where(eq(wikiEntries.entryId, operation.entryId))
      .for('update'));
    if (entry === undefined) return yield* Effect.fail(new Error('A Wiki entry row disappeared inside its transaction'));

    const build = typeof builder === 'function' ? builder : (yield* builder.prepare(transaction));
    const [committed] = yield* portStep(() => transaction
      .select(wikiEntryRevisionColumns)
      .from(wikiEntryRevisions)
      .where(eq(wikiEntryRevisions.revisionId, operation.operationId)));
    if (committed !== undefined) {
      if (committed.entryId !== operation.entryId) reject('operation_reused');
      return { status: 'selected', revision: committed } as Outcome;
    }
    if (operation.base !== ANY_HEAD && entry.headRevisionId !== operation.base) {
      return yield* Effect.fail(new Unselectable({ status: 'conflict', headRevisionId: entry.headRevisionId }));
    }

    const { headRevisionId } = entry;
    const [head] = headRevisionId === null ? [] : (yield* portStep(() => transaction
      .select({
        ...wikiEntryRevisionColumns,
        document: wikiEntryRevisions.document,
        sourceMaterialHash: wikiEntryRevisions.sourceMaterialHash,
      })
      .from(wikiEntryRevisions)
      .where(eq(wikiEntryRevisions.revisionId, headRevisionId))));
    const next = yield* build(head ?? null, transaction);
    const [revision] = yield* portStep(() => transaction
      .insert(wikiEntryRevisions)
      .values({
        ...next,
        revisionId: operation.operationId,
        entryId: operation.entryId,
        parentRevisionId: entry.headRevisionId,
        actorProfileId: operation.actorProfileId,
      })
      .returning(wikiEntryRevisionColumns));
    if (revision === undefined) return yield* Effect.fail(new Error('A Wiki revision insert returned no row'));
    yield* portStep(() => transaction
      .update(wikiEntries)
      .set({ headRevisionId: revision.revisionId, updatedAt: sql`now()` })
      .where(eq(wikiEntries.entryId, operation.entryId)));
    return { status: 'selected', revision } as Outcome;
  })).pipe(
    // `reject` throws an outcome from plain code; any other defect stays one.
    Effect.catchDefect((defect) => defect instanceof Unselectable ? Effect.fail(defect) : Effect.die(defect)),
    // Each operation throws only the outcomes of its own union.
    Effect.catchIf((error) => error instanceof Unselectable, (error) => Effect.succeed(error.outcome as Outcome)),
    Effect.withSpan('wiki-authoring.select-revision'),
  );
}

function humanContent(actorProfileId: string) {
  return {
    contentAuthor: 'human',
    contentAuthorProfileId: actorProfileId,
    contentModel: null,
    contentWritingRuleRevision: null,
  } as const;
}

/** The version of an available release and the document kind of its entry; rejects anything else. */
const initialSource = Effect.fn('wiki-authoring.initial-source')(function* (
  transaction: WorkshopDatabaseTransaction,
  entryId: string,
  releaseId: string,
): Effect.fn.Return<Readonly<{ kind: WikiEntryKind; version: string }>, unknown> {
  const [entry] = yield* portStep(() => transaction
    .select({
      kind: workshopPackageReleaseEntries.kind,
      version: workshopPackageReleases.version,
    })
    .from(workshopPackageReleaseEntries)
    .innerJoin(
      workshopPackageReleases,
      eq(workshopPackageReleases.releaseId, workshopPackageReleaseEntries.releaseId),
    )
    .where(and(
      eq(workshopPackageReleaseEntries.releaseId, releaseId),
      eq(workshopPackageReleaseEntries.entryId, entryId),
      wikiDocumentedReleaseEntries(),
      isNull(workshopPackageReleases.yankedAt),
    )));
  const kind = entry === undefined ? null : workshopEntryWikiKind(entry.kind);
  if (entry === undefined || kind === null) return reject('source_unusable');
  return { kind, version: entry.version };
});

/**
 * Saves a human revision. With a head it keeps the head's identity, images,
 * sources and visibility and replaces the text. Without one it starts the
 * entry, listed, from `initial`.
 */
export function saveWikiEntryRevision(
  database: WorkshopDatabase,
  input: WikiRevisionOperation & Readonly<{
    content: ReadonlyData<WikiEntryContent>;
    initial?: WikiEntryInitialSource;
  }>,
): Promise<WikiRevisionOutcome> {
  const { content, initial } = input;
  return runPromise(selectRevision(database, input, (head, transaction) => Effect.gen(function* () {
    if (head !== null) {
      const current = decodeDocument(head.revisionId, head.document);
      if (current.kind !== content.kind) reject('kind_mismatch');
      return {
        ...humanContent(input.actorProfileId),
        sourceReleaseId: head.sourceReleaseId,
        visibility: head.visibility,
        document: encodeDocument({
          ...documentText(content),
          id: current.id,
          images: current.images,
          sources: current.sources,
        }),
      };
    }
    if (initial === undefined) reject('source_required');
    const source = yield* initialSource(transaction, input.entryId, initial.releaseId);
    if (source.kind !== content.kind) reject('kind_mismatch');
    return {
      ...humanContent(input.actorProfileId),
      sourceReleaseId: initial.releaseId,
      visibility: 'listed',
      document: encodeDocument({
        ...documentText(content),
        id: workshopWikiEntryId(input.entryId),
        images: initial.images,
        sources: [{
          kind: 'workshop',
          releaseId: initial.releaseId,
          entryId: input.entryId,
          version: source.version,
        }],
      }),
    };
  })));
}

/**
 * Selects a new human revision holding an earlier revision's document and
 * source. The current visibility stays.
 */
export function restoreWikiEntryRevision(
  database: WorkshopDatabase,
  input: WikiRevisionOperation & Readonly<{ revisionId: string }>,
): Promise<WikiRevisionOutcome> {
  return runPromise(selectRevision(database, input, (head, transaction) => Effect.gen(function* () {
    const [restored] = yield* portStep(() => transaction
      .select({
        sourceReleaseId: wikiEntryRevisions.sourceReleaseId,
        document: wikiEntryRevisions.document,
      })
      .from(wikiEntryRevisions)
      .where(and(
        eq(wikiEntryRevisions.revisionId, input.revisionId),
        eq(wikiEntryRevisions.entryId, input.entryId),
      )));
    if (head === null || restored === undefined) return yield* Effect.fail(new Unselectable({ status: 'not_found' }));
    return {
      ...humanContent(input.actorProfileId),
      sourceReleaseId: restored.sourceReleaseId,
      visibility: head.visibility,
      document: restored.document,
    };
  })));
}

/**
 * Hides or republishes the head. The new revision keeps the head's document,
 * source and content authorship, so republished Agent content stays open to
 * automatic updates; only the actor and the visibility are new.
 */
export function setWikiEntryVisibility(
  database: WorkshopDatabase,
  input: WikiRevisionOperation & Readonly<{
    visibility: typeof wikiEntryRevisions.$inferSelect.visibility;
    /** Why the editor hides the entry, kept on the hiding revision. */
    reason?: string;
  }>,
): Promise<WikiRevisionOutcome> {
  return runPromise(selectRevision(database, input, (head) => Effect.sync(() => {
    if (head === null) throw new Unselectable({ status: 'not_found' });
    if (head.visibility === input.visibility) reject('visibility_unchanged');
    return {
      sourceReleaseId: head.sourceReleaseId,
      document: head.document,
      contentAuthor: head.contentAuthor,
      contentAuthorProfileId: head.contentAuthorProfileId,
      contentModel: head.contentModel,
      contentWritingRuleRevision: head.contentWritingRuleRevision,
      sourceMaterialHash: head.sourceMaterialHash,
      visibility: input.visibility,
      visibilityReason: input.visibility === 'hidden' ? input.reason ?? null : null,
    } satisfies NewRevision;
  })));
}

type GeneratedWikiDocumentInput = Readonly<{
  entryId: string;
  releaseId: string;
  content: ReadonlyData<WikiEntryContent>;
  images: readonly ManagedImage[];
  related: readonly WikiEntryCitation[];
}>;

export type WikiGeneratedRevisionInput = GeneratedWikiDocumentInput & Readonly<{
  runId: string;
  model: string;
  writingRuleRevision: string;
  /** `wikiSourceMaterialHash` of the entry in the release the document was written from. */
  sourceMaterialHash: string;
  actorProfileId: string | null;
  /** An in-flight v1 Workflow can still finish a previously authorized rewrite. */
  rewrite?: boolean;
}>;

export type WikiGeneratedProposalInput = GeneratedWikiDocumentInput & Readonly<{ runId: string; version: string }>;

function generatedDocument(input: GeneratedWikiDocumentInput, version: string): unknown {
  return encodeDocument({
    ...documentText(input.content),
    id: workshopWikiEntryId(input.entryId),
    images: input.images,
    sources: [
      { kind: 'workshop', releaseId: input.releaseId, entryId: input.entryId, version },
      ...input.related,
    ],
  });
}

/** Persist a checked result with its run. An editor may select it later. */
export function recordGeneratedWikiProposal(
  database: WorkshopDatabase,
  input: WikiGeneratedProposalInput,
): Promise<boolean> {
  return runPromise(Effect.gen(function* () {
    const proposal = yield* Effect.try({ try: () => generatedDocument(input, input.version), catch: (error) => error });
    yield* portStep(() => settleWikiGenerationEntries(database, input.runId, [{ entryId: input.entryId, status: 'proposed', proposal }]));
    return true;
  }).pipe(
    // A document the codec refuses is not proposed; the caller records the entry as invalid.
    Effect.catchIf((error) => error instanceof Unselectable, () => Effect.succeed(false)),
  ));
}

/** Apply the immutable proposal once, and only against the head the editor reviewed. */
export function acceptGeneratedWikiSummary(
  database: WorkshopDatabase,
  input: Omit<WikiRevisionOperation, 'operationId'> & { runId: string },
): Promise<WikiRevisionOutcome> {
  const operationId = wikiGenerationOperationId(input.runId, input.entryId);
  return runPromise(selectRevision(database, { ...input, operationId }, {
    prepare(transaction) {
      return Effect.gen(function* () {
        // A removed proposal stays unavailable even if its published revision still exists.
        const [candidate] = yield* portStep(() => transaction.select({
          proposal: wikiGenerationRunEntries.proposal,
          releaseId: wikiGenerationRuns.releaseId,
        })
          .from(wikiGenerationRunEntries)
          .innerJoin(wikiGenerationRuns, eq(wikiGenerationRuns.runId, wikiGenerationRunEntries.runId))
          .where(and(
            eq(wikiGenerationRunEntries.runId, input.runId),
            eq(wikiGenerationRunEntries.entryId, input.entryId),
            eq(wikiGenerationRunEntries.outcome, 'proposed'),
            eq(wikiGenerationRunEntries.acceptedRevisionPruned, false),
          ))
          .for('share', { of: wikiGenerationRuns }));
        if (candidate === undefined) return yield* Effect.fail(new Unselectable({ status: 'not_found' }));

        return (head: HeadRow | null) => Effect.gen(function* () {
          const proposal = decodeDocument(operationId, candidate.proposal);
          const source = yield* initialSource(transaction, input.entryId, candidate.releaseId);
          const current = head === null ? null : decodeDocument(head.revisionId, head.document);
          if (source.kind !== proposal.kind || current !== null && current.kind !== proposal.kind) reject('kind_mismatch');
          return {
            ...humanContent(input.actorProfileId),
            sourceReleaseId: head?.sourceReleaseId ?? candidate.releaseId,
            visibility: head?.visibility ?? 'listed',
            document: current === null ? candidate.proposal : encodeDocument({ ...current, summary: proposal.summary }),
          };
        });
      });
    },
  }));
}

/** Whether `releaseId` and `otherReleaseId` hold the entry with the same content. */
const sameContent = Effect.fn('wiki-authoring.same-content')(function* (
  transaction: WorkshopDatabaseTransaction,
  entryId: string,
  releaseId: string,
  otherReleaseId: string,
): Effect.fn.Return<boolean, unknown> {
  const [row] = yield* portStep(() => transaction
    .select({
      equal: wikiEntryContentEquals(
        sql`${entryId}::uuid`,
        sql`${releaseId}::uuid`,
        sql`${otherReleaseId}::uuid`,
      ),
    })
    .from(workshopPackageEntryIdentities)
    .where(eq(workshopPackageEntryIdentities.entryId, entryId)));
  return row?.equal === true;
});

/**
 * Admits a generated result for an entry under the automatic rule, inside the
 * selection's transaction after the head lock: the run must still hold the
 * entry pending, the source release must be available and hold the entry, the
 * head must be one `automaticWikiSelectionRefusal` lets go, and the release
 * must still be the one generation writes from, or hold the same content.
 * Returns the release's version.
 */
const admitGeneratedResult = Effect.fn('wiki-authoring.admit-generated-result')(function* (
  transaction: WorkshopDatabaseTransaction,
  input: Readonly<{ runId: string; entryId: string; releaseId: string; rewrite?: boolean }>,
  head: HeadRow | null,
  kind: WikiEntryKind,
): Effect.fn.Return<string, unknown> {
  // A delayed or replayed lane can only create a revision for an unsettled result.
  const [pending] = yield* portStep(() => transaction.select({ runId: wikiGenerationRuns.runId })
    .from(wikiGenerationRuns)
    .innerJoin(wikiGenerationRunEntries, eq(wikiGenerationRunEntries.runId, wikiGenerationRuns.runId))
    .where(and(
      eq(wikiGenerationRuns.runId, input.runId),
      eq(wikiGenerationRuns.status, 'running'),
      eq(wikiGenerationRunEntries.entryId, input.entryId),
      eq(wikiGenerationRunEntries.outcome, 'pending'),
    ))
    .for('share', { of: wikiGenerationRuns }));
  if (pending === undefined) return yield* Effect.fail(new Unselectable({ status: 'not_found' }));
  const source = yield* initialSource(transaction, input.entryId, input.releaseId);
  if (source.kind !== kind) reject('kind_mismatch');
  if (head !== null) {
    const [headSource] = yield* portStep(() => transaction
      .select({ version: workshopPackageReleases.version, yankedAt: workshopPackageReleases.yankedAt })
      .from(workshopPackageReleases)
      .where(eq(workshopPackageReleases.releaseId, head.sourceReleaseId)));
    if (headSource === undefined) return yield* Effect.fail(new Error(`Wiki revision ${head.revisionId} names a missing release`));
    const refusal = automaticWikiSelectionRefusal({
      visibility: head.visibility,
      contentAuthor: head.contentAuthor,
      sourceVersion: headSource.version,
      sourceAvailable: headSource.yankedAt === null,
      sourceContentEqual: (yield* sameContent(transaction, input.entryId, head.sourceReleaseId, input.releaseId)),
    }, source.version);
    // A historical rewrite still replaces a same-release head, and an unchanged older one as before.
    const rewritten = input.rewrite === true && (refusal === 'unchanged_source'
      || refusal === 'newer_source' && head.sourceReleaseId === input.releaseId);
    if (refusal !== null && !rewritten) return yield* Effect.fail(new Unselectable({ status: 'superseded', reason: refusal }));
  }
  // Read after the head lock: see readWikiGenerationTargets for the race with a release publication.
  const target = yield* readWikiEntryGenerationSource(transaction, input.entryId);
  if (target !== null && target.releaseId !== input.releaseId
    && !(yield* sameContent(transaction, input.entryId, input.releaseId, target.releaseId))) {
    return yield* Effect.fail(new Unselectable({ status: 'superseded', reason: 'changed_source' }));
  }
  return source.version;
});

/**
 * Selects a generated document under the automatic rule: the source release
 * must still be available and hold the entry, its content must be the
 * entry's content in the release generation writes from now
 * (`readWikiEntryGenerationSource`, read after the head lock), and the head
 * must be one `automaticWikiSelectionRefusal` lets go. So with v1.0 = A
 * selected, a late v1.1 = B result is discarded once v1.2 = A is released,
 * and a result equal to a still-eligible head is discarded as redundant.
 * The document is listed, carries the release's prepared images and names
 * the entries it cites after its own source. A replay of the operation finds
 * the revision it committed.
 */
export function selectGeneratedWikiEntryRevision(
  database: WorkshopDatabase,
  input: WikiGeneratedRevisionInput,
): Promise<WikiGeneratedRevisionOutcome> {
  const { content } = input;
  const operationId = wikiGenerationOperationId(input.runId, input.entryId);
  return runPromise(selectRevision<WikiGeneratedRevisionOutcome>(database, { ...input, operationId, base: ANY_HEAD }, (head, transaction) => Effect.gen(function* () {
    const version = yield* admitGeneratedResult(transaction, input, head, content.kind);
    return {
      contentAuthor: 'agent',
      contentAuthorProfileId: null,
      contentModel: input.model,
      contentWritingRuleRevision: input.writingRuleRevision,
      sourceMaterialHash: input.sourceMaterialHash,
      sourceReleaseId: input.releaseId,
      visibility: 'listed',
      document: generatedDocument(input, version),
    };
  })));
}

type ImageRefreshRun = Pick<WikiGeneratedRevisionInput, 'runId' | 'releaseId'>;
type ImageRefreshEntry = Pick<WikiGeneratedRevisionInput, 'entryId' | 'sourceMaterialHash' | 'images'>;

export type WikiImageRefreshBatch = ImageRefreshRun & Readonly<{
  entries: readonly ImageRefreshEntry[];
}>;

/**
 * What refreshing an entry's images came to: `unwritten` when its head is
 * not Agent content written from the same material, so the entry needs a
 * conversation; otherwise what selecting a generated document comes to.
 */
type WikiImageRefreshOutcome = WikiGeneratedRevisionOutcome | Readonly<{ status: 'unwritten' }>;

/**
 * Screen the batch in one query. A new or changed entry needs a conversation
 * and opens no transaction. A matching head still has to pass the locked
 * selection below. A previous attempt's committed revision must also pass
 * through the replay check, even when an editor has since replaced its head.
 * Only entries settled by the refresh appear in the result.
 */
export function refreshGeneratedWikiImages(
  database: WorkshopDatabase,
  { runId, releaseId, entries }: WikiImageRefreshBatch,
): Promise<ReadonlyMap<string, WikiGeneratedRevisionOutcome>> {
  return runPromise(Effect.gen(function* () {
    const outcomes = new Map<string, WikiGeneratedRevisionOutcome>();
    if (entries.length === 0) return outcomes;
    const operations = entries.map((entry) => ({ ...entry, operationId: wikiGenerationOperationId(runId, entry.entryId) }));
    const pairs = operations.map(({ entryId, operationId }) => sql`(${entryId}::uuid, ${operationId}::uuid)`);
    const committed = alias(wikiEntryRevisions, 'committed');
    const rows = yield* portStep(() => database
      .select({
        entryId: workshopPackageEntryIdentities.entryId,
        sourceMaterialHash: wikiEntryRevisions.sourceMaterialHash,
        committedId: committed.revisionId,
      })
      .from(workshopPackageEntryIdentities)
      .innerJoin(sql`(values ${sql.join(pairs, sql`, `)}) as requested(entry_id, operation_id)`,
        eq(workshopPackageEntryIdentities.entryId, sql`requested.entry_id`))
      .leftJoin(wikiEntries, eq(wikiEntries.entryId, workshopPackageEntryIdentities.entryId))
      .leftJoin(wikiEntryRevisions, eq(wikiEntryRevisions.revisionId, wikiEntries.headRevisionId))
      // Join by operation alone so selectRevision also detects an ID reused by a different entry.
      .leftJoin(committed, eq(committed.revisionId, sql`requested.operation_id`)));
    const heads = new Map(rows.map((row) => [row.entryId, row]));
    for (const entry of operations) {
      const head = heads.get(entry.entryId);
      if (head === undefined) {
        outcomes.set(entry.entryId, { status: 'not_found' });
        continue;
      }
      if (head.sourceMaterialHash !== entry.sourceMaterialHash && head.committedId === null) continue;
      const outcome = yield* refreshGeneratedWikiEntryImages(database, { ...entry, runId, releaseId });
      if (outcome.status !== 'unwritten') outcomes.set(entry.entryId, outcome);
    }
    return outcomes;
  }));
}

/**
 * Carries an Agent head to a release whose entry the Agent would read the
 * same, without a model: the head's writing, model and writing rule, with
 * this release's images and source. It applies the automatic rule exactly as
 * a generated result would and takes the same operation ID, so a replay
 * finds the revision it committed and a later conversation for the entry is
 * not written twice.
 */
function refreshGeneratedWikiEntryImages(
  database: WorkshopDatabase,
  input: ImageRefreshRun & ImageRefreshEntry & Pick<Selection, 'operationId'>,
): Effect.Effect<WikiImageRefreshOutcome, unknown> {
  return selectRevision<WikiImageRefreshOutcome>(
    database,
    { ...input, base: ANY_HEAD, actorProfileId: null },
    (head, transaction) => Effect.gen(function* () {
      if (head === null || head.contentAuthor !== 'agent' || head.contentModel === null
        || head.contentWritingRuleRevision === null || head.sourceMaterialHash !== input.sourceMaterialHash) {
        return yield* Effect.fail(new Unselectable({ status: 'unwritten' }));
      }
      const current = decodeDocument(head.revisionId, head.document);
      const version = yield* admitGeneratedResult(transaction, input, head, current.kind);
      const own = (source: (typeof current.sources)[number]) => source.kind === 'workshop' && source.entryId === input.entryId;
      return {
        contentAuthor: 'agent',
        contentAuthorProfileId: null,
        contentModel: head.contentModel,
        contentWritingRuleRevision: head.contentWritingRuleRevision,
        sourceMaterialHash: input.sourceMaterialHash,
        sourceReleaseId: input.releaseId,
        visibility: 'listed',
        document: encodeDocument({
          ...current,
          images: input.images,
          sources: [
            { kind: 'workshop', releaseId: input.releaseId, entryId: input.entryId, version },
            ...current.sources.filter((source) => !own(source)),
          ],
        }),
      };
    }),
  );
}
