import type { AnyPgColumn } from 'drizzle-orm/pg-core';

type WorkshopSubmissionLineageReference = Readonly<{
  packageRecordId: AnyPgColumn;
  submissionId: AnyPgColumn;
}>;

type WorkshopPackageReleaseReference = Readonly<{
  packageRecordId: AnyPgColumn;
  releaseId: AnyPgColumn;
}>;

let workshopSubmissionLineageReference: WorkshopSubmissionLineageReference | null = null;
let workshopPackageReleaseReference: WorkshopPackageReleaseReference | null = null;

/**
 * Drizzle evaluates table extra config lazily, after the complete schema module
 * has loaded. Registering the target columns here keeps the database's circular
 * workflow/submission relationship declarative without introducing a runtime
 * module cycle between the authoring and validation schema files.
 */
export function registerWorkshopSubmissionLineageReference(
  reference: WorkshopSubmissionLineageReference,
): void {
  if (
    workshopSubmissionLineageReference !== null
    && (
      workshopSubmissionLineageReference.packageRecordId !== reference.packageRecordId
      || workshopSubmissionLineageReference.submissionId !== reference.submissionId
    )
  ) {
    throw new Error('Workshop submission lineage reference is already registered');
  }

  workshopSubmissionLineageReference = reference;
}

export function getWorkshopSubmissionLineageReference(): WorkshopSubmissionLineageReference {
  if (workshopSubmissionLineageReference === null) {
    throw new Error('Workshop submission lineage reference is not registered');
  }

  return workshopSubmissionLineageReference;
}

/**
 * Registers the immutable release identity without creating a runtime import
 * cycle between authoring workflows and publication tables.
 */
export function registerWorkshopPackageReleaseReference(
  reference: WorkshopPackageReleaseReference,
): void {
  if (
    workshopPackageReleaseReference !== null
    && (
      workshopPackageReleaseReference.packageRecordId !== reference.packageRecordId
      || workshopPackageReleaseReference.releaseId !== reference.releaseId
    )
  ) {
    throw new Error('Workshop package release reference is already registered');
  }

  workshopPackageReleaseReference = reference;
}

export function getWorkshopPackageReleaseReference(): WorkshopPackageReleaseReference {
  if (workshopPackageReleaseReference === null) {
    throw new Error('Workshop package release reference is not registered');
  }

  return workshopPackageReleaseReference;
}
