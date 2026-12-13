import type { OperationContext, OperationResult } from '@daoyuan/cli/operation';
import type * as Effect from 'effect/Effect';
import type { z } from 'zod';

import type { RulesetDeclaration, WorkerDeclaration } from '@daoyuan/app-manifest/declaration';
import type { Provisions, ProvisionName } from '@daoyuan/app-manifest/provisions';

/**
 * Where a capability runs. `cli` runs in this workspace; `provision` in the
 * one workspace whose declaration provides it; `each` once per declared
 * target, each in its App's workspace. An `each` contract's input key named
 * after the facet narrows the run to one target; without it every target runs.
 */
export type Placement =
  | Readonly<{ kind: 'cli'; conditions?: readonly string[] }>
  | Readonly<{ kind: 'provision'; provision: ProvisionName }>
  | Readonly<{ kind: 'each'; facet: 'worker'; requires?: WorkerRequirement }>
  | Readonly<{ kind: 'each'; facet: 'ruleset'; requires?: 'emergency' }>;

/** Optional parts of a Worker declaration a capability needs; Workers without it are not targets. */
export type WorkerRequirement = 'deploy' | 'runtimeEnvironment' | 'responseStore';

export function inCli(conditions?: readonly string[]) {
  return { kind: 'cli', ...(conditions ? { conditions } : {}) } as Readonly<{ kind: 'cli'; conditions?: readonly string[] }>;
}

export function inProvision<Name extends ProvisionName>(provision: Name): Readonly<{ kind: 'provision'; provision: Name }> {
  return { kind: 'provision', provision };
}

export function eachWorker<const Requirement extends WorkerRequirement | undefined = undefined>(requires?: Requirement) {
  return { kind: 'each', facet: 'worker', ...(requires ? { requires } : {}) } as Readonly<{
    kind: 'each';
    facet: 'worker';
    requires?: Requirement;
  }>;
}

export function eachRuleset<const Requirement extends 'emergency' | undefined = undefined>(requires?: Requirement) {
  return { kind: 'each', facet: 'ruleset', ...(requires ? { requires } : {}) } as Readonly<{
    kind: 'each';
    facet: 'ruleset';
    requires?: Requirement;
  }>;
}

/** What a capability receives about the target it runs for. */
type Subject<P extends Placement> =
  P extends Readonly<{ kind: 'provision'; provision: infer Name extends ProvisionName }>
    ? Readonly<{ provision: Provisions[Name] }>
    : P extends Readonly<{ facet: 'worker' }>
      ? Readonly<{ name: string; worker: WorkerDeclaration }>
      : P extends Readonly<{ facet: 'ruleset' }>
        ? Readonly<{ name: string; ruleset: RulesetDeclaration; packageFilter: string }>
        : Readonly<Record<never, never>>;

/**
 * The cheap half of a capability: everything `--help` and `daoyuan schema`
 * need without loading its module graph. Its implementation is
 * `src/domains/<id with dots as slashes>.ts`.
 */
type ContractCommon<Input extends z.ZodObject, P extends Placement> = Readonly<{
  /** The command path joined by dots. */
  id: string;
  summary: string;
  /** Flat strict object of strings, enums, booleans and string arrays. */
  input: Input;
  /** Mutating operations write only when their input says `apply`. */
  mutating: boolean;
  runsIn: P;
  stdin?: 'secret';
}>;

export type OperationContract<Input extends z.ZodObject = z.ZodObject, P extends Placement = Placement> =
  ContractCommon<Input, P> & (
    | Readonly<{
      /** One JSON envelope, output in the run log, bounded by `timeoutMs`. */
      execution?: 'envelope';
      /** Deadline of one target's run. */
      timeoutMs: number;
    }>
    | Readonly<{
      /** Long-running work with the terminal's stdio; no envelope, run directory or deadline. */
      execution: 'stream';
      timeoutMs?: never;
    }>
  );

export type CapabilityContext<P extends Placement = Placement> = OperationContext & Readonly<{
  subject: Subject<P>;
}>;

/**
 * A capability's implementation. `run` is an Effect: the worker runs it on the
 * live clock, tests on a virtual one. Its waits end when `context.signal`
 * aborts (the deadline); the operation still reports its own result.
 */
export type Operation<Input extends z.ZodObject = z.ZodObject, P extends Placement = Placement> = OperationContract<Input, P> & Readonly<{
  run(input: z.output<Input>, context: CapabilityContext<P>): Effect.Effect<OperationResult, unknown>;
}>;

export function defineOperationContract<Input extends z.ZodObject, P extends Placement>(
  contract: OperationContract<Input, P>,
): OperationContract<Input, P> {
  return contract;
}

export function defineOperation<Input extends z.ZodObject, P extends Placement>(
  contract: OperationContract<Input, P>,
  run: Operation<Input, P>['run'],
): Operation<Input, P> {
  return { ...contract, run };
}

/** Repository-relative implementation module of a contract id. */
export function implementationModule(id: string): string {
  return `tooling/daoyuan-ops-cli/src/domains/${id.replaceAll('.', '/')}.ts`;
}
