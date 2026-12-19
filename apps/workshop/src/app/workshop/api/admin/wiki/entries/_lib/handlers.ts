import 'server-only';

import { z } from 'zod';

import { WORKSHOP_RELEASE_ENTRY_ID_PREFIX } from '@daoyuan/content/workshop-identity';
import { wikiEntryDocumentCodec, type WikiEntryDocument } from '@daoyuan/content/wiki-dataset';
import type { WorkshopDatabaseExecutor } from '@daoyuan/database/workshop/contract';
import { isWorkshopEntityEntry, isWorkshopReplacementEntry } from '@daoyuan/domain/entry-content/facts';
import type { ReleaseDocument } from '@daoyuan/domain/registry/release-document';
import { readWikiEntryRevisionDocument } from '@daoyuan/wiki-authoring/publication';
import {
  readWikiEntryEditorState,
  readWikiEntryHistory,
  readWikiEntryRevision,
  readWikiPackageEntries,
  type WikiEntryEditorState,
  type WikiEntryHistoryItem,
} from '@daoyuan/wiki-authoring/server/entry-editor';
import {
  acceptGeneratedWikiSummary,
  restoreWikiEntryRevision,
  saveWikiEntryRevision,
  setWikiEntryVisibility,
  type WikiEntryInitialSource,
  type WikiRevisionOutcome,
} from '@daoyuan/wiki-authoring/server/entry-revisions';
import {
  prepareWikiReleaseImages,
  type WikiReleaseImagePreparation,
} from '@daoyuan/wiki-authoring/server/release-images';
import { workshopBrowserJsonResponse } from '@daoyuan/workshop-client/server/browser-json';
import {
  WIKI_ENTRY_ADMIN_SCHEMA_VERSION,
  WIKI_REVISION_CONFLICT_CODE,
  wikiEntryEditorResponseSchema,
  WIKI_ENTRY_REVISION_COMMAND_MAX_BYTES,
  wikiAuthoringUuidSchema,
  wikiEntryRevisionCommandSchema,
  wikiEntryRevisionMutationResponseSchema,
  wikiEntryRevisionResponseSchema,
  wikiPackageEntriesResponseSchema,
  type WikiEntryPublishedState,
  type WikiEntryRevisionCommand,
  type WikiEntryRevisionView,
} from '@daoyuan/workshop-administration/domain';
import type { WikiEntryContent } from '@daoyuan/content/wiki-dataset/entry-content';
import {
  workshopModerationPackageRecordIdSchema,
  type WorkshopPackageReleaseGovernanceReadModelV1,
} from '@daoyuan/workshop-governance/moderation/domain';
import {
  readWorkshopPackageReleaseGovernancePackage,
} from '@daoyuan/workshop-governance/moderation/server/release-governance';
import { reportWorkshopFailure } from '@daoyuan/workshop-observability/server/reporter';

import {
  requireWikiContentAdministrationAccess,
} from '@daoyuan/workshop-administration/server/access-policy';

import { createWorkshopRegistryBackedRequestIdentity } from '@/app/workshop/_lib/request-identity-runtime';
import {
  evaluateWorkshopBrowserMutation,
  type WorkshopBrowserMutationGuardResult,
} from '@/app/workshop/api/_lib/browser-mutation';
import {
  WORKSHOP_ADMIN_API_NO_STORE_HEADERS,
  hasNoQueryParameters,
  parseWorkshopJson,
  readWorkshopRouteParameters,
} from '@/app/workshop/api/_lib/http';

import { withWorkshopDb } from '@/platform/database';
import { loadWorkshopAvailableReleaseDocument } from '@/platform/registry/materialized-runtime';
import { createWorkshopBlobPlatform } from '#workshop/provider/blob';
import { deriveReleaseImageOg } from '#workshop/provider/release-image-og';
import {
  readPublishedWikiEntryRevision,
  requestWikiEditorPublication,
  type WikiPublicationStart,
} from '#workshop/provider/wiki-publication';

import {
  projectWorkshopPublisherAdminHttpError,
  workshopPublisherAdminHttpError,
} from '../../../_lib/http';
import { respondWorkshopRoute } from '@/app/workshop/api/_lib/http-effect';
import * as Effect from 'effect/Effect';
import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';

type WorkshopEnvironment = Readonly<Record<string, string | undefined>>;
type Release = Readonly<{ contentBaseUrl: string; document: ReleaseDocument }>;
type DynamicParameters = Promise<unknown>;

/** Image preparation stops at a batch; a first save repeats it this many times at most. */
const IMAGE_PREPARATION_ROUNDS = 4;

const entryParametersSchema = z.strictObject({ entryId: wikiAuthoringUuidSchema });
const revisionParametersSchema = z.strictObject({
  entryId: wikiAuthoringUuidSchema,
  revisionId: wikiAuthoringUuidSchema,
});
const packageParametersSchema = z.strictObject({
  packageRecordId: workshopModerationPackageRecordIdSchema,
});

export type WikiEntryEditorHandlerDependencies = Readonly<{
  environment: WorkshopEnvironment;
  evaluateMutationRequest: (request: Request, environment: WorkshopEnvironment) => WorkshopBrowserMutationGuardResult;
  requireAccess: (request: Request, environment: WorkshopEnvironment) => Promise<string>;
  database: WorkshopDatabaseExecutor;
  /**
   * The work as its versions page heads it, read as the request's actor after access was
   * granted; null when no published work has the record ID.
   */
  readWork: (
    request: Request,
    environment: WorkshopEnvironment,
    packageRecordId: string,
  ) => Promise<WorkshopPackageReleaseGovernanceReadModelV1['package'] | null>;
  loadRelease: (identity: Readonly<{ packageId: string; version: string }>) => Promise<Release | null>;
  /** Completes a release's entity images and derives the OG objects one batch reaches. */
  prepareImages: (release: Release, signal: AbortSignal) => Promise<WikiReleaseImagePreparation>;
  /** Requests one publication run. It never rejects: a start that fails is reported by its owner. */
  /** Asks for a publish run of the packages these entries belong to. */
  requestPublication: (entryIds: readonly string[]) => Promise<WikiPublicationStart>;
  /** The document revision the public catalog shows for the entry; undefined when it cannot be known. */
  readPublishedRevision: (
    entry: Readonly<{ packageId: string; entryId: string }>,
  ) => Promise<string | null | undefined>;
}>;

function contentOf(document: WikiEntryDocument): WikiEntryContent {
  const text = {
    title: document.title,
    aliases: document.aliases,
    keywords: document.keywords,
    summary: document.summary,
    body: document.body,
  };
  return document.kind === 'character'
    ? { ...text, kind: 'character', facets: document.facets, extras: document.extras ?? {} }
    : { ...text, kind: 'lore', category: document.category };
}

function imagesOf(document: WikiEntryDocument) {
  return document.images.map(({ url, theme }) => ({ url, theme }));
}

function revisionView(revision: WikiEntryHistoryItem): WikiEntryRevisionView {
  return {
    revisionId: revision.revisionId,
    parentRevisionId: revision.parentRevisionId,
    title: revision.title,
    sourceReleaseId: revision.sourceReleaseId,
    sourceVersion: revision.sourceVersion,
    contentAuthor: revision.contentAuthor,
    contentAuthorName: revision.contentAuthorName,
    contentModel: revision.contentModel,
    contentWritingRuleRevision: revision.contentWritingRuleRevision,
    actorName: revision.actorName,
    visibility: revision.visibility,
    createdAt: revision.createdAt.toISOString(),
  };
}

/** The ID a release document gives the entry whose registry UUID is `entryId`. */
function releaseEntryId(entryId: string): string {
  return `${WORKSHOP_RELEASE_ENTRY_ID_PREFIX}${entryId}`;
}

function releaseEntry(release: Release | null, entryId: string) {
  const entry = release?.document.entries[releaseEntryId(entryId)];
  // A replacement patches another owner's entry; only added entries are Wiki subjects.
  return entry !== undefined && isWorkshopEntityEntry(entry) && !isWorkshopReplacementEntry(entry) ? entry : null;
}

function conflictResponse(): Response {
  return workshopBrowserJsonResponse(z.unknown(), {
    schemaVersion: WIKI_ENTRY_ADMIN_SCHEMA_VERSION,
    data: {
      code: WIKI_REVISION_CONFLICT_CODE,
      message: 'The Wiki entry changed after it was read',
    },
  }, { status: 409, headers: WORKSHOP_ADMIN_API_NO_STORE_HEADERS });
}

export function createWikiEntryEditorHttpHandlers(dependencies: WikiEntryEditorHandlerDependencies) {
  const { environment, database } = dependencies;

  /** Access, then the read; every failure leaves through the shared projection. */
  const read = Effect.fn('workshop.api.read')(function* (
    request: Request,
    operation: string,
    run: () => Effect.Effect<Response, unknown>,
  ): Effect.fn.Return<Response, unknown> {
    if (environment.DAOYUAN_WORKSHOP_ZONE_ENABLED !== 'true') {
      return workshopPublisherAdminHttpError('NOT_FOUND');
    }
    if (request.method !== 'GET' || request.body !== null || !hasNoQueryParameters(request)) {
      return workshopPublisherAdminHttpError('INVALID_REQUEST');
    }
    return yield* portStep(() => respondWorkshopRoute('administration', Effect.gen(function* () {
      yield* portStep(() => dependencies.requireAccess(request, environment));
      return yield* run();
    }), {
      request,
      subsystem: 'administration',
      operation,
      project: projectWorkshopPublisherAdminHttpError,
    }));
  });

  /** A release's document, or null when it cannot be read now; reads degrade without it. */
  function loadReleaseForRead(packageId: string, version: string): Effect.Effect<Release | null> {
    return portStep(() => dependencies.loadRelease({ packageId, version })).pipe(
      Effect.catch((error) => Effect.sync(() => {
        reportWorkshopFailure(error, {
          boundary: 'http',
          subsystem: 'administration',
          operation: 'load_wiki_entry_source',
        });
        return null;
      })),
    );
  }

  function publishedState(
    state: WikiEntryEditorState,
    headRevision: string | null,
  ): Effect.Effect<WikiEntryPublishedState> {
    return portStep(() => dependencies.readPublishedRevision(state)).pipe(
      // An unreadable published revision is reported to the editor as an unknown state.
      Effect.orElseSucceed(() => undefined),
      Effect.map((published): WikiEntryPublishedState => {
        if (published === undefined) return 'unknown';
        const selected = state.public ? headRevision : null;
        if (selected !== published) return 'pending';
        return published === null ? 'absent' : 'live';
      }),
    );
  }

  /** The release and prepared images a first revision is written against. */
  const initialSource = Effect.fn('workshop.api.initial-source')(function* (
    state: WikiEntryEditorState,
    signal: AbortSignal,
  ): Effect.fn.Return<WikiEntryInitialSource | 'unavailable', unknown> {
    const { initialSource: source } = state;
    if (source === null) return 'unavailable';
    const release = yield* portStep(() => dependencies.loadRelease({
      packageId: state.packageId,
      version: source.version,
    }));
    if (releaseEntry(release, state.entryId) === null || release === null) return 'unavailable';
    for (let round = 0; round < IMAGE_PREPARATION_ROUNDS; round += 1) {
      const preparation = yield* portStep(() => dependencies.prepareImages(release, signal));
      if (preparation.pending > 0) continue;
      const sourceEntryId = releaseEntryId(state.entryId);
      const images = preparation.entries.find(({ entryId }) => entryId === sourceEntryId)?.images;
      return { releaseId: source.releaseId, images: images ?? [] };
    }
    return 'unavailable';
  });

  const select = Effect.fn('workshop.api.select')(function* (
    command: WikiEntryRevisionCommand['data'],
    entryId: string,
    actorProfileId: string,
    signal: AbortSignal,
  ): Effect.fn.Return<WikiRevisionOutcome | 'source_unavailable', unknown> {
    const operation = { operationId: command.operationId, entryId, base: command.base, actorProfileId };
    const { action } = command;
    if (action.type === 'accept_generated_summary') {
      return yield* portStep(() => database((connection) => acceptGeneratedWikiSummary(connection, {
        entryId, base: command.base, actorProfileId, runId: action.runId,
      })));
    }
    if (action.type === 'restore') {
      return yield* portStep(() => database((connection) => restoreWikiEntryRevision(connection, {
        ...operation, revisionId: action.revisionId,
      })));
    }
    if (action.type === 'set_visibility') {
      return yield* portStep(() => database((connection) => setWikiEntryVisibility(connection, {
        ...operation, visibility: action.visibility,
      })));
    }
    let initial: WikiEntryInitialSource | undefined;
    if (command.base === null) {
      const state = yield* portStep(() => database((connection) => readWikiEntryEditorState(connection, entryId)));
      if (state === null) return { status: 'not_found' };
      // With a head the operation answers the conflict; images are prepared only for a first save.
      if (state.head === null) {
        const source = yield* initialSource(state, signal);
        if (source === 'unavailable') return 'source_unavailable';
        initial = source;
      }
    }
    return yield* portStep(() => database((connection) => saveWikiEntryRevision(connection, {
      ...operation,
      content: action.content,
      ...(initial === undefined ? {} : { initial }),
    })));
  });

  return Object.freeze({
    /** A work as its pages head it, with the character and Worldbook entries of its highest available release. */
    listPackageEntries(request: Request, params: DynamicParameters): Promise<Response> {
      return runPromise(read(request, 'list_wiki_package_entries', () => Effect.gen(function* () {
        const parameters = yield* readWorkshopRouteParameters(params, packageParametersSchema);
        if (!parameters) return workshopPublisherAdminHttpError('NOT_FOUND');
        const [work, listing] = yield* Effect.all([portStep(() => dependencies.readWork(request, environment, parameters.packageRecordId)), portStep(() => database((connection) => readWikiPackageEntries(connection, parameters.packageRecordId)))], { concurrency: 'unbounded' });
        if (work === null || listing === null) return workshopPublisherAdminHttpError('NOT_FOUND');
        const listed = listing.release;
        const release = listed === null
          ? null
          : (yield* loadReleaseForRead(listing.packageId, listed.version));
        return workshopBrowserJsonResponse(wikiPackageEntriesResponseSchema, {
          schemaVersion: WIKI_ENTRY_ADMIN_SCHEMA_VERSION,
          data: {
            package: work,
            release: listing.release,
            entries: listing.entries.map((entry) => ({
              entryId: entry.entryId,
              kind: entry.kind,
              name: releaseEntry(release, entry.entryId)?.content.displayName ?? null,
              head: entry.head === null ? null : {
                revisionId: entry.head.revisionId,
                title: entry.head.title,
                visibility: entry.head.visibility,
                contentAuthor: entry.head.contentAuthor,
                sourceCurrent: entry.head.sourceCurrent,
              },
            })),
          },
        }, { headers: WORKSHOP_ADMIN_API_NO_STORE_HEADERS });
      })));
    },

    /** An entry's head, source, public state and history. */
    getEntry(request: Request, params: DynamicParameters): Promise<Response> {
      return runPromise(read(request, 'get_wiki_entry', () => Effect.gen(function* () {
        const parameters = yield* readWorkshopRouteParameters(params, entryParametersSchema);
        if (!parameters) return workshopPublisherAdminHttpError('NOT_FOUND');
        const state = yield* portStep(() => database((connection) => readWikiEntryEditorState(connection, parameters.entryId)));
        if (state === null) return workshopPublisherAdminHttpError('NOT_FOUND');
        // The head document is decoded once, for its content and its revision.
        const head = state.head === null ? null : readWikiEntryRevisionDocument(state.head.document);
        if (state.head !== null && head === null) {
          return yield* Effect.fail(new Error(`Wiki revision ${state.head.revisionId} holds an invalid document`));
        }
        const { initialSource } = state;
        const [history, published, release] = yield* Effect.all([
          portStep(() => database((connection) => readWikiEntryHistory(connection, state.entryId))),
          publishedState(state, head?.revision ?? null),
          initialSource === null ? Effect.succeed(null) : loadReleaseForRead(state.packageId, initialSource.version),
        ], { concurrency: 'unbounded' });
        const headDocument = head?.data ?? null;
        const headRevision = history.find(({ revisionId }) => revisionId === state.head?.revisionId);
        const source = releaseEntry(release, state.entryId);
        return workshopBrowserJsonResponse(wikiEntryEditorResponseSchema, {
          schemaVersion: WIKI_ENTRY_ADMIN_SCHEMA_VERSION,
          data: {
            entryId: state.entryId,
            packageRecordId: state.packageRecordId,
            packageId: state.packageId,
            packageWithdrawn: state.packageWithdrawn,
            kind: headDocument?.kind ?? state.initialSource?.kind ?? null,
            latestRelease: state.latestRelease,
            head: state.head === null || headDocument === null || headRevision === undefined ? null : {
              revision: revisionView(headRevision),
              content: contentOf(headDocument),
              images: imagesOf(headDocument),
              sourceAvailable: state.head.sourceAvailable,
            },
            source: source === null || state.initialSource === null ? null : {
              version: state.initialSource.version,
              name: source.content.displayName,
              keys: source.content.worldbook.keys,
              text: source.content.worldbook.content,
            },
            public: state.public,
            published,
            history: history.map(revisionView),
          },
        }, { headers: WORKSHOP_ADMIN_API_NO_STORE_HEADERS });
      })));
    },

    /** The content of one revision, as history shows it before a restore. */
    getRevision(request: Request, params: DynamicParameters): Promise<Response> {
      return runPromise(read(request, 'get_wiki_entry_revision', () => Effect.gen(function* () {
        const parameters = yield* readWorkshopRouteParameters(params, revisionParametersSchema);
        if (!parameters) return workshopPublisherAdminHttpError('NOT_FOUND');
        const revision = yield* portStep(() => database((connection) => (
          readWikiEntryRevision(connection, parameters.entryId, parameters.revisionId)
        )));
        if (revision === null) return workshopPublisherAdminHttpError('NOT_FOUND');
        const document = wikiEntryDocumentCodec.decode(revision.document).data;
        return workshopBrowserJsonResponse(wikiEntryRevisionResponseSchema, {
          schemaVersion: WIKI_ENTRY_ADMIN_SCHEMA_VERSION,
          data: {
            revisionId: revision.revisionId,
            content: contentOf(document),
            images: imagesOf(document),
          },
        }, { headers: WORKSHOP_ADMIN_API_NO_STORE_HEADERS });
      })));
    },

    /**
     * Saves, restores, hides or republishes: one selection, then one
     * publication start. A conflict answers 409 and writes nothing; a failed
     * start still answers the committed revision.
     */
    selectRevision(request: Request, params: DynamicParameters): Promise<Response> {
      return runPromise(Effect.gen(function* () {
        if (environment.DAOYUAN_WORKSHOP_ZONE_ENABLED !== 'true') {
          return workshopPublisherAdminHttpError('NOT_FOUND');
        }
        const boundary = dependencies.evaluateMutationRequest(request, environment);
        if (!boundary.ok) {
          return workshopPublisherAdminHttpError(
            boundary.reason === 'CONFIGURATION_INVALID' ? 'SERVICE_UNAVAILABLE' : 'NOT_FOUND',
          );
        }
        return yield* portStep(() => respondWorkshopRoute('administration', Effect.gen(function* () {
          const actorProfileId = yield* portStep(() => dependencies.requireAccess(request, environment));
          if (request.method !== 'POST' || !hasNoQueryParameters(request)) {
            return workshopPublisherAdminHttpError('INVALID_REQUEST');
          }
          const parameters = yield* readWorkshopRouteParameters(params, entryParametersSchema);
          if (!parameters) return workshopPublisherAdminHttpError('NOT_FOUND');
          const command = yield* parseWorkshopJson(request, wikiEntryRevisionCommandSchema, {
            maxBytes: WIKI_ENTRY_REVISION_COMMAND_MAX_BYTES,
          });
          if (!command.ok) return workshopPublisherAdminHttpError(command.code, command.status);

          const outcome = yield* select(command.value.data, parameters.entryId, actorProfileId, request.signal);
          if (outcome === 'source_unavailable') return workshopPublisherAdminHttpError('SERVICE_UNAVAILABLE');
          if (outcome.status === 'not_found') return workshopPublisherAdminHttpError('NOT_FOUND');
          if (outcome.status === 'conflict') return conflictResponse();
          if (outcome.status === 'rejected') return workshopPublisherAdminHttpError('INVALID_REQUEST');

          const publication = (yield* portStep(() => dependencies.requestPublication([parameters.entryId]))) === 'started' ? 'started' : 'not_started';
          return workshopBrowserJsonResponse(wikiEntryRevisionMutationResponseSchema, {
            schemaVersion: WIKI_ENTRY_ADMIN_SCHEMA_VERSION,
            data: { revisionId: outcome.revision.revisionId, publication },
          }, { headers: WORKSHOP_ADMIN_API_NO_STORE_HEADERS });
        }), {
          request,
          subsystem: 'administration',
          operation: 'select_wiki_entry_revision',
          project: projectWorkshopPublisherAdminHttpError,
        }));
      }));
    },
  });
}

const requestIdentity = createWorkshopRegistryBackedRequestIdentity();

export const wikiEntryEditorHttpHandlers = createWikiEntryEditorHttpHandlers({
  environment: process.env,
  evaluateMutationRequest: evaluateWorkshopBrowserMutation,
  requireAccess: (request, environment) => (
    requireWikiContentAdministrationAccess(request, requestIdentity, environment)
  ),
  database: withWorkshopDb,
  readWork: (request, environment, packageRecordId) => runPromise(Effect.gen(function* () {
  return (
    yield* portStep(() => requestIdentity.withExistingActor(
      request,
      (actor, transaction) => readWorkshopPackageReleaseGovernancePackage(actor, transaction, packageRecordId),
      environment,
    ))
  )?.result ?? null;
})),
  loadRelease: loadWorkshopAvailableReleaseDocument,
  prepareImages: (release, signal) => prepareWikiReleaseImages({
    contentBaseUrl: release.contentBaseUrl,
    document: release.document,
    publicStore: createWorkshopBlobPlatform().publicStore,
    derive: deriveReleaseImageOg,
    signal,
  }),
  requestPublication: requestWikiEditorPublication,
  readPublishedRevision: readPublishedWikiEntryRevision,
});
