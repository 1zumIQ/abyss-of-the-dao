import 'server-only';

import type { WorkshopActor } from '@daoyuan/workshop-governance/identity/domain';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import type { ValidationRunReadModelV1 } from '@/modules/validation/domain';

import { createDrizzleWorkshopValidationCatalogPort } from './drizzle-catalog';
import { readDrizzleValidationRun } from './drizzle-run-read';
import { unwrapValidationPersistenceResult } from './persistence-result';
import { ACTIVE_WORKSHOP_VALIDATION_RULESET_VERSION } from '@daoyuan/rules/submission/ruleset-version';
import { projectPersistedValidationRun } from './run-read-model';

const validationCatalog = createDrizzleWorkshopValidationCatalogPort();

/**
 * Reads and projects one author-visible Validation run. This query owns no
 * executor, rule registry, Workflow dispatcher, or persistence writer.
 */
export async function readCurrentWorkshopValidationRun(
  actor: WorkshopActor,
  transaction: WorkshopDatabaseTransaction,
  validationRunId: string,
): Promise<ValidationRunReadModelV1> {
  const catalog = await validationCatalog.readCurrent(transaction);
  const persisted = unwrapValidationPersistenceResult(
    await readDrizzleValidationRun(transaction, { actor, validationRunId }),
  );
  return projectPersistedValidationRun(persisted, {
    rulesetVersion: ACTIVE_WORKSHOP_VALIDATION_RULESET_VERSION,
    catalogHash: catalog.catalogHash,
  });
}
