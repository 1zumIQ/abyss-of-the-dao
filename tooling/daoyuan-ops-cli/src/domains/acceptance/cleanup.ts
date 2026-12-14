import { lstat, rm } from 'node:fs/promises';
import { isAbsolute, relative, resolve } from 'node:path';

import { createOperatorClient, resolveOperatorCredential, type OperatorClient } from '@daoyuan/cli/operator';
import { operatorCredentialPath } from '@daoyuan/cli/credentials';
import { failed, type OperationContext } from '@daoyuan/cli/operation';
import { z } from 'zod';
import * as Effect from 'effect/Effect';
import { awaitPort, portStep } from '@daoyuan/effect-kit/ports';

import { defineOperation } from '../../kernel/operation';
import { acceptanceCleanupContract } from './contract';
import { runDaoyuan, renderDaoyuan } from './invoke';
import { resourceState } from './render';
import { readAcceptance, resourceKey, updateAcceptance, type ResourceRecord } from './store';
import { step } from '../../kernel/step';

/**
 * Cleanup of exactly the resources the acceptance record owns. Ownership
 * is what the record says, never a name match or an environment scan:
 * `shared` resources are excluded, `retained` and `audit` ones are kept,
 * and only `disposable` ones are cleaned, each through its existing
 * supported operation and read back. Every per-resource outcome is written
 * to the record as it happens, so a repeated plan lists only what remains.
 */
type PlanItem = Readonly<{
  resource: string;
  target: ResourceRecord['target'];
  disposition: ResourceRecord['disposition'];
  state: string;
  action: 'clean' | 'keep' | 'exclude' | 'done' | 'unsupported';
  reason: string;
  operation?: string;
}>;

// `@daoyuan/editor/authoring/domain` `deletedUnpublishedPackageSchemaV1` in the version-1 authoring envelope.
const deletedSchema = z.looseObject({ schemaVersion: z.literal(1), data: z.looseObject({ packageRecordId: z.string() }) });
// The draft editor read; only its existence and publication matter here.
const editorSchema = z.looseObject({
  schemaVersion: z.literal(1),
  data: z.looseObject({ publication: z.looseObject({ status: z.string() }).nullable().optional() }),
});

function packageOperations(resource: ResourceRecord) {
  const draft = resource.locator.draft;
  return {
    remove: `DELETE /workshop/api/authoring/packages/${encodeURIComponent(resource.id)}`,
    readBack: draft ? `/workshop/api/drafts/${encodeURIComponent(draft)}/editor` : null,
  };
}

function planItem(resource: ResourceRecord): PlanItem {
  const base = { resource: resourceKey(resource), target: resource.target, disposition: resource.disposition, state: resourceState(resource) };
  if (resource.disposition === 'shared') return { ...base, action: 'exclude', reason: 'Shared resource: used by this acceptance, not owned by it' };
  if (resource.disposition === 'audit') return { ...base, action: 'keep', reason: 'Immutable audit or publication history is retained' };
  if (resource.disposition === 'retained') return { ...base, action: 'keep', reason: resource.note ?? 'Intentionally retained' };
  if (resource.cleanup?.status === 'cleaned' || resource.cleanup?.status === 'gone') {
    return { ...base, action: 'done', reason: `Cleaned ${resource.cleanup.at}` };
  }
  switch (resource.kind) {
    case 'tavern-fixture':
      return resource.locator.fixture
        ? { ...base, action: 'clean', reason: 'Stop the fixture and delete its temporary root', operation: renderDaoyuan(['tavern', 'fixture', 'clean', '--fixture', resource.locator.fixture, '--apply']) }
        : { ...base, action: 'unsupported', reason: 'Record the fixture manifest with --locator fixture=<fixture.json>' };
    case 'workshop-package':
      if (resource.target === 'local') return { ...base, action: 'unsupported', reason: 'Workshop packages live on preview or production' };
      return resource.locator.draft
        ? { ...base, action: 'clean', reason: 'Delete the unpublished package as its owner, then read the draft back', operation: packageOperations(resource).remove }
        : { ...base, action: 'unsupported', reason: 'Record the package draft with --locator draft=<draftId> so deletion can be read back' };
    case 'auth-file':
      return resource.locator.path && isAbsolute(resource.locator.path)
        ? { ...base, action: 'clean', reason: 'Delete the task-created temporary authentication file', operation: `rm ${resource.locator.path}` }
        : { ...base, action: 'unsupported', reason: 'Record the file with --locator path=<absolute path>' };
  }
}

type Cleaned = Readonly<{ status: 'cleaned' | 'gone'; detail: string; runId?: string }>;

const cleanFixture = Effect.fn('ops-cli.acceptance.clean-fixture')(function* (resource: ResourceRecord, context: OperationContext): Effect.fn.Return<Cleaned, unknown> {
  const fixture = resource.locator.fixture!;
  const status = yield* runDaoyuan(context, ['tavern', 'fixture', 'status', '--fixture', fixture]);
  if (status.status === 'blocked') return { status: 'gone', detail: `No fixture manifest at ${fixture}`, ...(status.runId ? { runId: status.runId } : {}) };
  const instance = (status.data as { fixture?: { instanceId?: string } } | undefined)?.fixture?.instanceId;
  if (instance && instance !== resource.id) return yield* Effect.fail(failed(`${fixture} is fixture instance ${instance}, not the recorded ${resource.id}; nothing was stopped`));
  const cleaned = yield* runDaoyuan(context, ['tavern', 'fixture', 'clean', '--fixture', fixture, '--apply']);
  if (cleaned.status !== 'passed') return yield* Effect.fail(failed(`tavern fixture clean ${cleaned.status}: ${cleaned.reason ?? ''} (run ${cleaned.runId})`));
  const after = yield* runDaoyuan(context, ['tavern', 'fixture', 'status', '--fixture', fixture]);
  if (after.status !== 'blocked') return yield* Effect.fail(failed(`Fixture ${resource.id} still exists after cleaning (run ${after.runId})`));
  return { status: 'cleaned', detail: `Removed fixture ${resource.id}`, ...(cleaned.runId ? { runId: cleaned.runId } : {}) };
});

const packageExists = Effect.fn('ops-cli.acceptance.package-exists')(function* (client: OperatorClient, path: string): Effect.fn.Return<'absent' | 'unpublished' | 'published', unknown> {
  const response = yield* awaitPort(client.json({ path, schema: editorSchema.or(z.unknown()), statuses: [200, 404] }));
  if (response.status === 404) return 'absent';
  const editor = editorSchema.safeParse(response.data);
  return editor.success && editor.data.data.publication ? 'published' : 'unpublished';
});

const cleanPackage = Effect.fn('ops-cli.acceptance.clean-package')(function* (resource: ResourceRecord, clients: Map<string, OperatorClient>, context: OperationContext): Effect.fn.Return<Cleaned, unknown> {
  const target = resource.target as 'preview' | 'production';
  let client = clients.get(target);
  if (!client) {
    client = createOperatorClient(target, (yield* awaitPort(resolveOperatorCredential(target, context.environment, context.repositoryRoot))), context.signal);
    clients.set(target, client);
  }
  const { readBack } = packageOperations(resource);
  const before = yield* packageExists(client, readBack!);
  if (before === 'absent') return { status: 'gone', detail: 'The draft no longer exists; no write was needed' };
  if (before === 'published') {
    return yield* Effect.fail(failed(`Package ${resource.id} has a publication; published history is withdrawn through moderation, not deleted. Record it as audit or retained`));
  }
  yield* awaitPort(client.json({
    method: 'DELETE',
    path: `/workshop/api/authoring/packages/${encodeURIComponent(resource.id)}`,
    body: { schemaVersion: 1, data: {} },
    schema: deletedSchema,
  }));
  if ((yield* packageExists(client, readBack!)) !== 'absent') return yield* Effect.fail(failed(`Package ${resource.id} is still readable after deletion`));
  return { status: 'cleaned', detail: 'Deleted the unpublished package and read back its absence' };
});

const cleanAuthFile = Effect.fn('ops-cli.acceptance.clean-auth-file')(function* (resource: ResourceRecord, context: OperationContext): Effect.fn.Return<Cleaned, unknown> {
  const path = resolve(resource.locator.path!);
  if (path === operatorCredentialPath(context.environment)) return yield* Effect.fail(failed('The shared operator credential file is never owned by an acceptance; use daoyuan auth logout'));
  if (!relative(context.repositoryRoot, path).startsWith('..')) return yield* Effect.fail(failed(`${path} is inside the repository; only task-created temporary files are removed`));
  const info = yield* portStep(() => lstat(path)).pipe(
    // A file that is already gone is the outcome the cleanup wants.
    Effect.catchIf((error) => (error as NodeJS.ErrnoException).code === 'ENOENT', () => Effect.succeed(null)),
  );
  if (!info) return { status: 'gone', detail: 'The file no longer exists' };
  if (!info.isFile()) return yield* Effect.fail(failed(`${path} is not a regular file`));
  yield* portStep(() => rm(path));
  const remains = yield* portStep(() => lstat(path)).pipe(Effect.as(true), Effect.catch(() => Effect.succeed(false)));
  if (remains) return yield* Effect.fail(failed(`${path} still exists after removal`));
  return { status: 'cleaned', detail: `Removed ${path}` };
});

export default defineOperation(acceptanceCleanupContract, Effect.fn('ops-cli.acceptance.cleanup')(function* (input, context) {
  const record = yield* step(context, 'read-record', readAcceptance(context.repositoryRoot, context.environment, input.acceptance));
  const selected = input.resource
    ? record.resources.filter((resource) => input.resource!.includes(resourceKey(resource)))
    : record.resources;
  const unknown = (input.resource ?? []).filter((key) => !record.resources.some((resource) => resourceKey(resource) === key));
  if (unknown.length) return yield* Effect.fail(failed(`Not recorded in acceptance ${input.acceptance}: ${unknown.join(', ')}`));
  const plan = selected.map(planItem);
  const pending = plan.filter((item) => item.action === 'clean');
  if (!input.apply) {
    context.steps.skip('clean-resources', pending.length ? `Dry run: pass --apply to clean ${pending.length} resource(s)` : 'Nothing to clean');
    return { status: 'passed', data: { acceptance: record.id, applied: false, plan, pending: pending.map((item) => item.resource) } };
  }
  const clients = new Map<string, OperatorClient>();
  const outcomes: Record<string, Readonly<{ status: string; detail: string }>> = {};
  for (const item of pending) {
    const resource = selected.find((candidate) => resourceKey(candidate) === item.resource)!;
    const cleanup: NonNullable<ResourceRecord['cleanup']> = yield* step(context, `clean:${item.resource}`, Effect.suspend(() => {
      if (resource.kind === 'tavern-fixture') return cleanFixture(resource, context);
      if (resource.kind === 'workshop-package') return cleanPackage(resource, clients, context);
      return cleanAuthFile(resource, context);
    })).pipe(
      Effect.map((result): NonNullable<ResourceRecord['cleanup']> => (
        { status: result.status, at: new Date().toISOString(), detail: result.detail, ...(result.runId ? { runId: result.runId } : {}) }
      )),
      Effect.catch((error) => Effect.succeed<NonNullable<ResourceRecord['cleanup']>>(
        { status: 'failed', at: new Date().toISOString(), detail: (error as Error).message },
      )),
    );
    outcomes[item.resource] = { status: cleanup.status, detail: cleanup.detail ?? '' };
    // Persist each outcome before the next write, so an interruption keeps completed work.
    yield* updateAcceptance(context.repositoryRoot, context.environment, input.acceptance, (current) => ({
      ...current!,
      resources: current!.resources.map((candidate) => (resourceKey(candidate) === item.resource ? { ...candidate, cleanup } : candidate)),
    }));
  }
  const after = yield* readAcceptance(context.repositoryRoot, context.environment, input.acceptance);
  const remaining = (input.resource ? after.resources.filter((resource) => input.resource!.includes(resourceKey(resource))) : after.resources)
    .map(planItem).filter((item) => item.action === 'clean' || item.action === 'unsupported');
  const failures = Object.entries(outcomes).filter(([, outcome]) => outcome.status === 'failed');
  return {
    status: failures.length ? 'failed' : 'passed',
    ...(failures.length ? { reason: failures.map(([key, outcome]) => `${key}: ${outcome.detail}`).join('; ') } : {}),
    data: { acceptance: record.id, applied: true, outcomes, remaining, kept: plan.filter((item) => item.action === 'keep' || item.action === 'exclude') },
  };
}));
