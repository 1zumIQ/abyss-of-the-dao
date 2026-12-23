import { failed } from '@daoyuan/cli/operation';
import type { Target } from '@daoyuan/cli/target';

import type { MigrationJournal } from '@daoyuan/app-manifest/provisions';
import * as Effect from 'effect/Effect';
import { portStep } from '@daoyuan/effect-kit/ports';
import { defineOperation } from '../../kernel/operation';
import { provisionContext } from '../../kernel/provision-context';
import { dbMigrateContract } from './contract';
import { step } from '../../kernel/step';

/**
 * Migrations past an observed journal waterline. The runner reconciles every
 * journal hash before applying; the dry run checks the count and waterline.
 */
export function pendingMigrations(
  target: Target,
  plan: readonly Readonly<{ tag: string; hash: string }>[],
  journal: MigrationJournal,
) {
  const applied = journal.entryCount;
  if (applied > plan.length) throw failed(`The ${target} journal is ahead of this repository's migrations: it records ${applied}, the repository has ${plan.length}`);
  if (journal.waterline && journal.waterline.hash !== plan[applied - 1]?.hash) {
    throw failed(`The ${target} journal waterline does not match this repository's migration lineage at migration ${applied} (${plan[applied - 1]?.tag ?? 'none'})`);
  }
  return { alreadyAppliedCount: applied, pending: plan.slice(applied).map((migration) => migration.tag) };
}

export default defineOperation(dbMigrateContract, Effect.fn('ops-cli.db.migrate')(function* ({ target, apply }, context) {
  const database = context.subject.provision;
  const connection = yield* step(context, 'resolve-connection', portStep(() => (
    database.connection(target, provisionContext(context))
  )));
  const plan = database.migrationPlan();
  if (!apply) {
    const evidence = yield* step(context, 'read-journal', portStep(() => database.preflight(target, connection)));
    return { status: 'passed', data: { target, applied: false, ...pendingMigrations(target, plan, evidence.data.journal) } };
  }
  const result = yield* step(context, 'apply-migrations', portStep(() => database.migrate(target, connection, plan)));
  return {
    status: 'passed',
    data: { target, applied: true, alreadyAppliedCount: result.alreadyAppliedCount, appliedMigrations: result.applied },
  };
}));
