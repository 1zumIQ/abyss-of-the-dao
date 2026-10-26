import { z } from 'zod';

export type MaybePromise<Value> = Value | Promise<Value>;

export type RuleSeverity = 'error' | 'warning' | 'info';

export interface RuleIdentity {
  readonly ruleId: string;
  readonly ruleVersion: string;
  readonly target: string;
}

export interface Rule<Input, Finding> extends RuleIdentity {
  readonly evaluate: (input: Input) => MaybePromise<readonly Finding[]>;
}

export interface RuleBinding<Input, Finding> {
  readonly rule: RuleIdentity;
  readonly evaluate: (input: Input) => MaybePromise<readonly Finding[]>;
  /** Stops at the first Promise without scheduling any later selected input. */
  readonly evaluateSync: (input: Input) => readonly Finding[];
}

export interface Ruleset<Input, Finding> {
  readonly rulesetVersion: string;
  readonly rules: readonly Readonly<{
    definition: RuleIdentity;
    evaluate: (input: Input) => MaybePromise<readonly Finding[]>;
    evaluateSync: (input: Input) => readonly Finding[];
    severity: RuleSeverity;
  }>[];
}

export interface RuleResult<Finding> extends RuleIdentity {
  readonly severity: RuleSeverity;
  readonly findings: readonly Finding[];
}

export interface RulesetResult<Finding> {
  readonly rulesetVersion: string;
  readonly results: readonly RuleResult<Finding>[];
  readonly summary: Readonly<{
    errorCount: number;
    warningCount: number;
    infoCount: number;
    gate: 'passed' | 'blocked';
  }>;
}

export interface RuleExecutionOptions<Finding> {
  readonly stopOnError?: boolean;
  readonly evaluate?: (
    operation: () => MaybePromise<readonly Finding[]>,
    rule: RuleIdentity,
  ) => MaybePromise<readonly Finding[]>;
  readonly normalizeFindings?: (
    findings: readonly Finding[],
    rule: RuleIdentity,
  ) => readonly Finding[];
  readonly onRuleComplete?: (
    result: RuleResult<Finding>,
    ordinal: number,
  ) => MaybePromise<void>;
}

export class RuleExecutionError extends Error {
  readonly ruleId: string;
  readonly phase: 'evaluate' | 'complete';

  constructor(ruleId: string, phase: 'evaluate' | 'complete', cause: unknown) {
    super(`Rule ${ruleId} failed during ${phase}`, { cause });
    this.name = 'RuleExecutionError';
    this.ruleId = ruleId;
    this.phase = phase;
  }
}

/** Rule and ruleset versions share one bounded token grammar. */
export const ruleVersionSchema = z.string().min(1).max(64).regex(/^[a-z0-9][a-z0-9._-]*$/u);
const versionSchema = ruleVersionSchema;
const identitySchema = z.object({
  ruleId: z.string().min(1).max(128).regex(/^[a-z][a-z0-9]*(?:[._-][a-z0-9]+)*$/u),
  ruleVersion: versionSchema,
  target: z.string().refine((value) => value.trim().length > 0),
});
const severitySchema = z.enum(['error', 'warning', 'info']);

function assertEvaluator(evaluate: unknown): asserts evaluate is (...args: never[]) => unknown {
  if (typeof evaluate !== 'function') {
    throw new TypeError('A rule must provide an evaluate function');
  }
}

export function defineRule<Input, Finding>(definition: Rule<Input, Finding>): Rule<Input, Finding> {
  const identity = identitySchema.parse(definition);
  assertEvaluator(definition.evaluate);
  return Object.freeze({ ...identity, evaluate: definition.evaluate });
}

function isPromiseLike(value: unknown): value is PromiseLike<unknown> {
  return value !== null
    && (typeof value === 'object' || typeof value === 'function')
    && 'then' in value
    && typeof value.then === 'function';
}

function requireSynchronous<Value>(value: MaybePromise<Value>): Value {
  if (isPromiseLike(value)) {
    // The asynchronous operation has already started. Observe a rejection even
    // though this caller cannot await its result.
    void Promise.resolve(value).catch(() => undefined);
    throw new TypeError('Synchronous rule execution cannot accept a Promise');
  }
  return value as Value;
}

function isReadonlyArray(value: unknown): value is readonly unknown[] {
  return Array.isArray(value);
}

function requireFindings<Finding>(value: unknown): readonly Finding[] {
  requireSynchronous(value);
  if (!isReadonlyArray(value)) {
    throw new TypeError('A rule must return an array of findings');
  }
  return value as readonly Finding[];
}

function synchronousEvaluator<Input, Finding>(
  definition: Rule<Input, Finding> | RuleBinding<Input, Finding>,
): (input: Input) => readonly Finding[] {
  if ('rule' in definition) {
    assertEvaluator(definition.evaluateSync);
    const evaluateSync = definition.evaluateSync;
    return (input: Input) => requireSynchronous(evaluateSync(input));
  }
  const evaluate = definition.evaluate;
  return (input: Input) => requireSynchronous(evaluate(input));
}

export function scopeRule<Root, Input, Finding, Scope, MappedFinding>(
  definition: Rule<Input, Finding> | RuleBinding<Input, Finding>,
  options: Readonly<{
    select: (root: Root) => readonly Readonly<{ input: Input; scope: Scope }>[];
    mapFinding: (finding: Finding, scope: Scope) => MappedFinding;
  }>,
): RuleBinding<Root, MappedFinding> {
  const rule = 'rule' in definition ? definition.rule : definition;
  identitySchema.parse(rule);
  assertEvaluator(definition.evaluate);
  assertEvaluator(options.select);
  assertEvaluator(options.mapFinding);
  const evaluateInput = definition.evaluate;
  const evaluateInputSync = synchronousEvaluator(definition);
  const { select, mapFinding } = options;

  function evaluateSelected(root: Root, synchronous: boolean): MaybePromise<readonly MappedFinding[]> {
    const selected = requireSynchronous(select(root));
    if (!isReadonlyArray(selected)) {
      throw new TypeError('A rule scope must select an array of inputs');
    }
    const findings: MappedFinding[] = [];
    function append(values: unknown, scope: Scope): void {
      for (const finding of requireFindings<Finding>(values)) {
        findings.push(requireSynchronous(mapFinding(finding, scope)));
      }
    }
    function visit(start: number): MaybePromise<readonly MappedFinding[]> {
      for (let index = start; index < selected.length; index += 1) {
        const { input, scope } = selected[index];
        const values = synchronous ? evaluateInputSync(input) : evaluateInput(input);
        if (isPromiseLike(values)) {
          return Promise.resolve(values).then((resolved) => {
            append(resolved, scope);
            return visit(index + 1);
          });
        }
        append(values, scope);
      }
      return Object.freeze(findings);
    }
    return visit(0);
  }

  return Object.freeze({
    rule,
    evaluate: (root: Root) => evaluateSelected(root, false),
    evaluateSync: (root: Root) => requireSynchronous(evaluateSelected(root, true)),
  });
}

export function defineRuleset<Input, Finding>(input: Readonly<{
  rulesetVersion: string;
  rules: readonly Readonly<{
    definition: Rule<Input, Finding> | RuleBinding<Input, Finding>;
    severity: RuleSeverity;
  }>[];
}>): Ruleset<Input, Finding> {
  const rulesetVersion = versionSchema.parse(input.rulesetVersion);
  if (!isReadonlyArray(input.rules) || input.rules.length === 0) {
    throw new TypeError('A ruleset must contain at least one rule');
  }
  const ruleIds = new Set<string>();
  const rules = input.rules.map(({ definition, severity }) => {
    const rule = 'rule' in definition ? definition.rule : definition;
    identitySchema.parse(rule);
    assertEvaluator(definition.evaluate);
    if (ruleIds.has(rule.ruleId)) {
      throw new TypeError(`A ruleset cannot register ruleId ${rule.ruleId} more than once`);
    }
    ruleIds.add(rule.ruleId);
    return Object.freeze({
      definition: Object.freeze(rule),
      evaluate: definition.evaluate,
      evaluateSync: synchronousEvaluator(definition),
      severity: severitySchema.parse(severity),
    });
  });
  return Object.freeze({ rulesetVersion, rules: Object.freeze(rules) });
}

function createRuleResult<Input, Finding>(
  rule: Ruleset<Input, Finding>['rules'][number],
  value: unknown,
  normalizeFindings: RuleExecutionOptions<Finding>['normalizeFindings'],
): RuleResult<Finding> {
  const findings = requireFindings<Finding>(value);
  const normalized = normalizeFindings ? normalizeFindings(findings, rule.definition) : findings;
  return Object.freeze({
    ruleId: rule.definition.ruleId,
    ruleVersion: rule.definition.ruleVersion,
    target: rule.definition.target,
    severity: rule.severity,
    findings: Object.freeze([...requireFindings<Finding>(normalized)]),
  });
}

function createRulesetResult<Finding>(
  rulesetVersion: string,
  results: readonly RuleResult<Finding>[],
): RulesetResult<Finding> {
  const counts = { error: 0, warning: 0, info: 0 };
  for (const result of results) counts[result.severity] += result.findings.length;
  return Object.freeze({
    rulesetVersion,
    results: Object.freeze([...results]),
    summary: Object.freeze({
      errorCount: counts.error,
      warningCount: counts.warning,
      infoCount: counts.info,
      gate: counts.error > 0 ? 'blocked' : 'passed',
    }),
  });
}

type Execution<Finding> = Generator<() => MaybePromise<unknown>, RulesetResult<Finding>, unknown>;

// Both runners drive this same ordered execution. Only awaiting an operation
// differs; ownership, normalization, completion, stopping, and totals live here.
function* executeRuleset<Input, Finding>(
  ruleset: Ruleset<Input, Finding>,
  input: Input,
  options: RuleExecutionOptions<Finding>,
  synchronous: boolean,
): Execution<Finding> {
  const results: RuleResult<Finding>[] = [];
  for (const [ordinal, rule] of ruleset.rules.entries()) {
    let result: RuleResult<Finding>;
    try {
      const operation = () => synchronous ? rule.evaluateSync(input) : rule.evaluate(input);
      const value: unknown = yield () => options.evaluate
        ? options.evaluate(operation, rule.definition)
        : operation();
      result = createRuleResult(rule, value, options.normalizeFindings);
    } catch (cause) {
      throw new RuleExecutionError(rule.definition.ruleId, 'evaluate', cause);
    }
    try {
      if (options.onRuleComplete) {
        yield () => options.onRuleComplete?.(result, ordinal);
      }
    } catch (cause) {
      throw new RuleExecutionError(rule.definition.ruleId, 'complete', cause);
    }
    results.push(result);
    if (options.stopOnError && result.severity === 'error' && result.findings.length > 0) break;
  }
  return createRulesetResult(ruleset.rulesetVersion, results);
}

export function runRulesetSync<Input, Finding>(
  ruleset: Ruleset<Input, Finding>,
  input: Input,
  options: RuleExecutionOptions<Finding> = {},
): RulesetResult<Finding> {
  const execution = executeRuleset(ruleset, input, options, true);
  let step = execution.next();
  while (!step.done) {
    let value: unknown;
    try {
      value = requireSynchronous(step.value());
    } catch (cause) {
      execution.throw(cause);
      throw cause;
    }
    step = execution.next(value);
  }
  return step.value;
}

export async function runRuleset<Input, Finding>(
  ruleset: Ruleset<Input, Finding>,
  input: Input,
  options: RuleExecutionOptions<Finding> = {},
): Promise<RulesetResult<Finding>> {
  const execution = executeRuleset(ruleset, input, options, false);
  let step = execution.next();
  while (!step.done) {
    let value: unknown;
    try {
      value = await step.value();
    } catch (cause) {
      execution.throw(cause);
      throw cause;
    }
    step = execution.next(value);
  }
  return step.value;
}
