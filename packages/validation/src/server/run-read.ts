import 'server-only';

import type { WorkshopActor } from '@daoyuan/workshop-governance/identity/domain';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import type { ValidationRunReadModelV1 } from '@daoyuan/validation/domain';

import type { WorkshopValidationCatalogPort } from './catalog';
import type { ValidationDraftStateReader } from './draft-port';
import { readDrizzleValidationRun } from './drizzle-run-read';
import { unwrapValidationPersistenceResult } from './persistence-result';
import { ACTIVE_WORKSHOP_VALIDATION_RULESET_VERSION } from '@daoyuan/rules/submission/ruleset-version';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort } from '@daoyuan/effect-kit/ports';
import { projectPersistedValidationRun } from './run-read-model';

/**
 * Reads and projects one author-visible Validation run. This query owns no
 * executor, rule registry, Workflow start binding, or persistence writer.
 */
export function createWorkshopValidationRunReader(
  validationCatalog: WorkshopValidationCatalogPort<WorkshopDatabaseTransaction>,
  drafts: ValidationDraftStateReader,
) {
  return function readCurrentWorkshopValidationRun(
    actor: WorkshopActor,
    transaction: WorkshopDatabaseTransaction,
    validationRunId: string,
  ): Promise<ValidationRunReadModelV1> {
    return runPromise(Effect.gen(function* () {
      const catalog = yield* awaitPort(validationCatalog.readCurrent(transaction));
      const persisted = unwrapValidationPersistenceResult(
        (yield* readDrizzleValidationRun(transaction, drafts, { actor, validationRunId })),
      );
      return projectPersistedValidationRun(persisted, {
        rulesetVersion: ACTIVE_WORKSHOP_VALIDATION_RULESET_VERSION,
        catalogHash: catalog.catalogHash,
      });
    }));
  };
}
