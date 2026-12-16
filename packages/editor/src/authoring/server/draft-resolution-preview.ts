import 'server-only';

import { markExpectedRejection } from '@daoyuan/monitoring/expected-rejection';
import { compareUtf16CodeUnits } from '@daoyuan/schema/text';

import {
  workshopDraftIdSchema,
} from '@daoyuan/editor/domain/contracts';
import {
  workshopDraftResolutionPreviewSchemaV1,
  workshopDraftResolutionPreviewVersionSchemaV1,
  type WorkshopDraftResolutionPreviewV1,
  type WorkshopDraftResolutionPreviewVersionV1,
} from '@daoyuan/editor/authoring/domain';
import { packageVersionSchema } from '@daoyuan/domain/mod-content/manifest';
import { isWorkshopReplacementEntry, workshopEntryDefaultEnabled } from '@daoyuan/domain/entry-content/facts';
import type { WorkshopActor } from '@daoyuan/workshop-governance/identity/domain';
import {
  prePublicationPackageCandidateSchemaV1,
  resolvePrePublicationCandidate,
  type PrePublicationPackageCandidateV1,
  type PrePublicationCandidateResolutionV1,
} from '@daoyuan/domain/resolution';
import type { ResolverIssue } from '@daoyuan/domain/resolution/contracts';
import {
  createDrizzleWorkshopTrustedPackageCatalogReadPort,
} from '@daoyuan/validation/resolution/server/drizzle-trusted-package-catalog';
import {
  createPublishedWorkshopTrustedCatalogLoader,
} from '@daoyuan/validation/resolution/server/published-catalog';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort } from '@daoyuan/effect-kit/ports';

import {
  canReadCurrentDraft,
  readCurrentDraftSource,
  type CurrentDraftSource,
} from './current-draft-source';

const RESOLUTION_PREVIEW_VERSION_PLACEHOLDER = '0.0.0';

export class WorkshopDraftResolutionPreviewError extends Error {
  readonly code = 'DRAFT_RESOLUTION_PREVIEW_CURRENT_INVALID';

  constructor(options?: ErrorOptions) {
    super('The current Workshop Draft cannot be projected for dependency resolution', options);
    this.name = 'WorkshopDraftResolutionPreviewError';
    markExpectedRejection(this);
  }
}

const loadTrustedCatalog = createPublishedWorkshopTrustedCatalogLoader(
  createDrizzleWorkshopTrustedPackageCatalogReadPort(),
);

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
  source: CurrentDraftSource,
  version: string,
): PrePublicationPackageCandidateV1 {
  return prePublicationPackageCandidateSchemaV1.parse({
    id: source.packageId,
    type: source.packageType,
    version,
    dependencies: source.draft.dependencies,
    conflicts: source.draft.conflicts,
    entries: Object.entries(source.draft.entries)
      .sort(([left], [right]) => compareUtf16CodeUnits(left, right))
      .map(([entryId, entry]) => (isWorkshopReplacementEntry(entry)
        ? { entryId, kind: entry.type, operation: 'replace', target: entry.target }
        : { entryId, kind: entry.type, operation: 'add', defaultEnabled: workshopEntryDefaultEnabled(entry) })),
  });
}

function projectInvalidVersionIssue(
  issue: ResolverIssue,
  candidateId: string,
): ResolverIssue {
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

export function readDraftResolutionPreview(
  transaction: WorkshopDatabaseTransaction,
  actor: WorkshopActor,
  rawDraftId: string,
): Promise<WorkshopDraftResolutionPreviewV1 | null> {
  return runPromise(Effect.gen(function* () {
    const draftId = workshopDraftIdSchema.parse(rawDraftId);
    const source = yield* readCurrentDraftSource(transaction, draftId);
    if (!source || !canReadCurrentDraft(actor, source)) return null;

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
      (yield* awaitPort(loadTrustedCatalog(transaction))),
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
  }));
}
