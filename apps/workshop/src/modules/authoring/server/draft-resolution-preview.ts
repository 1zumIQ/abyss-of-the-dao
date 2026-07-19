import 'server-only';

import {
  workshopDraftIdSchema,
  workshopDraftResolutionPreviewSchemaV1,
  workshopDraftResolutionPreviewVersionSchemaV1,
  type WorkshopDraftResolutionPreviewV1,
  type WorkshopDraftResolutionPreviewVersionV1,
} from '@/modules/authoring/domain';
import { packageVersionSchema } from '@/modules/content/domain';
import type { WorkshopActor } from '@/modules/identity/domain';
import type { WorkshopRequestIdentity } from '@/modules/identity/server';
import {
  prePublicationPackageCandidateSchemaV1,
  resolvePrePublicationCandidate,
  type PrePublicationPackageCandidateV1,
  type PrePublicationCandidateResolutionV1,
  type ResolverIssueV1,
  type TrustedCatalogSnapshotDataV1,
} from '@/modules/resolution/domain';

import {
  canReadWorkshopAuthoringCurrentDraft,
  type WorkshopAuthoringCurrentDraftSource,
  type WorkshopAuthoringCurrentDraftSourcePersistence,
} from './current-draft-source';

type WorkshopEnvironment = Readonly<Record<string, string | undefined>>;

const RESOLUTION_PREVIEW_VERSION_PLACEHOLDER = '0.0.0';

export class WorkshopDraftResolutionPreviewError extends Error {
  readonly code = 'DRAFT_RESOLUTION_PREVIEW_CURRENT_INVALID';

  constructor(options?: ErrorOptions) {
    super('The current Workshop Draft cannot be projected for dependency resolution', options);
    this.name = 'WorkshopDraftResolutionPreviewError';
  }
}

export type WorkshopTrustedCatalogLoader<Transaction> = (
  transaction: Transaction,
) => Promise<TrustedCatalogSnapshotDataV1>;

export type WorkshopDraftResolutionPreviewService<Transaction> = Readonly<{
  readResolutionPreview(
    transaction: Transaction,
    actor: WorkshopActor,
    draftId: string,
  ): Promise<WorkshopDraftResolutionPreviewV1 | null>;
}>;

export type WorkshopDraftResolutionPreviewRequestService = Readonly<{
  getResolutionPreview(
    request: Request,
    draftId: string,
    environment?: WorkshopEnvironment,
  ): Promise<WorkshopDraftResolutionPreviewV1 | null>;
}>;

function compareBinaryText(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function projectDraftVersion(
  value: string,
): WorkshopDraftResolutionPreviewVersionV1 {
  const parsed = packageVersionSchema.safeParse(value);
  return workshopDraftResolutionPreviewVersionSchemaV1.parse(parsed.success
    ? { status: 'valid', value: parsed.data }
    : value.length === 0
      ? {
          status: 'invalid',
          value,
          code: 'VERSION_REQUIRED',
          message: 'A release version is required',
        }
      : {
          status: 'invalid',
          value,
          code: 'VERSION_INVALID',
          message: 'Expected a canonical release SemVer',
        });
}

function parseResolutionCandidate(
  source: WorkshopAuthoringCurrentDraftSource,
  version: string,
): PrePublicationPackageCandidateV1 {
  return prePublicationPackageCandidateSchemaV1.parse({
    id: source.packageId,
    type: source.packageType,
    version,
    dependencies: source.draft.dependencies,
    conflicts: source.draft.conflicts,
    entries: Object.entries(source.draft.entries)
      .sort(([left], [right]) => compareBinaryText(left, right))
      .map(([entryId, entry]) => ({
        entryId,
        kind: entry.type,
        defaultEnabled: entry.type === 'regex'
          ? !entry.content.disabled
          : entry.type === 'character'
            ? entry.content.worldbook.enabled
            : entry.content.enabled,
      })),
  });
}

function projectInvalidVersionIssue(
  issue: ResolverIssueV1,
  candidateId: string,
): ResolverIssueV1 {
  const decisionTrail = issue.decisionTrail.filter(({ packageId }) => (
    packageId !== candidateId
  ));
  if (
    issue.code === 'DEPENDENCY_RANGE_UNSATISFIED'
    && issue.declaration.targetId === candidateId
  ) {
    return {
      ...issue,
      decisionTrail,
      availableVersions: issue.availableVersions.filter((version) => (
        version !== RESOLUTION_PREVIEW_VERSION_PLACEHOLDER
      )),
    };
  }
  return { ...issue, decisionTrail };
}

function projectInvalidVersionResolution(
  resolution: PrePublicationCandidateResolutionV1,
  candidateId: string,
): PrePublicationCandidateResolutionV1 {
  return {
    ...resolution,
    attempts: resolution.attempts.map((attempt) => attempt.status === 'resolved'
      ? attempt
      : {
          ...attempt,
          issues: attempt.issues.map((issue) => (
            projectInvalidVersionIssue(issue, candidateId)
          )),
        }),
  };
}

export function projectAuthoringDraftResolutionCandidate(
  source: WorkshopAuthoringCurrentDraftSource,
): PrePublicationPackageCandidateV1 {
  try {
    return parseResolutionCandidate(source, source.draft.version);
  } catch (error) {
    throw new WorkshopDraftResolutionPreviewError({ cause: error });
  }
}

export function createWorkshopDraftResolutionPreviewService<Transaction>(
  persistence: WorkshopAuthoringCurrentDraftSourcePersistence<Transaction>,
  loadTrustedCatalog: WorkshopTrustedCatalogLoader<Transaction>,
): WorkshopDraftResolutionPreviewService<Transaction> {
  return Object.freeze({
    async readResolutionPreview(transaction, actor, rawDraftId) {
      const draftId = workshopDraftIdSchema.parse(rawDraftId);
      const source = await persistence.readCurrentDraftSource(transaction, draftId);
      if (!source || !canReadWorkshopAuthoringCurrentDraft(actor, source)) return null;

      const version = projectDraftVersion(source.draft.version);
      let candidate: PrePublicationPackageCandidateV1;
      try {
        // The placeholder exists only to let the authoritative resolver inspect
        // the dependency graph while an author is between valid version values.
        // Consumers must evaluate this independent version diagnostic as well
        // as `resolvable`; the placeholder is removed from resolver diagnostics.
        candidate = parseResolutionCandidate(
          source,
          version.status === 'valid'
            ? version.value
            : RESOLUTION_PREVIEW_VERSION_PLACEHOLDER,
        );
      } catch (error) {
        throw new WorkshopDraftResolutionPreviewError({ cause: error });
      }
      const rawResolution = resolvePrePublicationCandidate(
        candidate,
        await loadTrustedCatalog(transaction),
      );
      const resolution = version.status === 'valid'
        ? rawResolution
        : projectInvalidVersionResolution(rawResolution, candidate.id);
      return workshopDraftResolutionPreviewSchemaV1.parse({
        draftId: source.draftId,
        revision: source.revision,
        version,
        ...resolution,
      });
    },
  });
}

export function createWorkshopDraftResolutionPreviewRequestService<Transaction>(
  identity: WorkshopRequestIdentity<Transaction>,
  service: WorkshopDraftResolutionPreviewService<Transaction>,
): WorkshopDraftResolutionPreviewRequestService {
  return Object.freeze({
    async getResolutionPreview(request, rawDraftId, environment) {
      const draftId = workshopDraftIdSchema.parse(rawDraftId);
      const outcome = await identity.withExistingActor(
        request,
        (actor, transaction) => service.readResolutionPreview(
          transaction,
          actor,
          draftId,
        ),
        environment,
      );
      return outcome?.result ?? null;
    },
  });
}
