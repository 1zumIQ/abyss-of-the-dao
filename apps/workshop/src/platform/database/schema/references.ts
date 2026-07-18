import type { AnyPgColumn } from 'drizzle-orm/pg-core';

type WorkshopSubmissionLineageReference = Readonly<{
  packageRecordId: AnyPgColumn;
  submissionId: AnyPgColumn;
}>;

let workshopSubmissionLineageReference: WorkshopSubmissionLineageReference | null = null;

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
