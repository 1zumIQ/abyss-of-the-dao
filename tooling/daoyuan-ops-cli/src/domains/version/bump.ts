import { OperationOutcomeError, type OperationResult } from '@daoyuan/cli/operation';
import * as Effect from 'effect/Effect';


import { defineOperation } from '../../kernel/operation';
import { step as recordStep } from '../../kernel/step';
import { versionBumpContract } from './contract';
import { cliStepRunner, stepCommand, type StepEnvelope, type StepFlags } from './steps';

type Data = Readonly<Record<string, unknown>>;

type StepReport = Readonly<{
  step: string;
  command: string;
  status: string;
  outcome: string;
  runId?: string;
  logPath?: string;
  artifactPath?: string;
  durationMs?: number;
  debugCommand?: string;
}>;

type Pending = Readonly<{ step: string; reason: string; items?: readonly string[]; next: string }>;

const AFTER_REGISTRATION = ['generate', 'build-inputs', 'summaries-update', 'build', 'validate'] as const;

function field<T>(data: Data | undefined, key: string): T | undefined {
  return data?.[key] as T | undefined;
}

function counts(value: unknown): string {
  const record = (value ?? {}) as Readonly<Record<string, number>>;
  return `+${record.added ?? 0} -${record.removed ?? 0} ~${(record.contentChanged ?? 0) + (record.renamed ?? 0)}`;
}

/**
 * The composite patch maintenance: every step is the registered granular
 * command, run in dependency order. A rerun repeats the cheap read steps and
 * finds completed work reused (identical source, existing registration,
 * current artifacts, unchanged summaries). Without --apply it plans up to
 * registration. It stops with `manual_required` where judgment or a commit
 * is needed, naming the exact continuation; it never pushes, deploys,
 * publishes, uploads images or calls a summary provider.
 */
export default defineOperation(versionBumpContract, Effect.fn('ops-cli.version.bump')(function* (input, context) {
  const run = cliStepRunner(context);
  const reports: StepReport[] = [];
  const pending: Pending[] = [];
  let applied = false;
  const bumpCommand = (extra: StepFlags = {}) => stepCommand(['version', 'bump'], {
    from: input.from,
    to: input.to,
    card: input.card,
    series: input.series,
    images: input.images,
    imagesRevision: input.imagesRevision,
    reviewed: input.reviewed,
    apply: input.apply,
    ...extra,
  });

  const step = Effect.fn('ops-cli.version.step')(function* (name: string, path: readonly string[], flags: StepFlags, outcome: (data: Data | undefined) => string): Effect.fn.Return<StepEnvelope, unknown> {
    const operation = path.join('.');
    const input_ = Object.fromEntries(Object.entries(flags).filter(([, value]) => value !== undefined && value !== false));
    return yield* recordStep(context, name, Effect.gen(function* () {
      const envelope = yield* run(path, flags);
      reports.push({
        step: name,
        command: stepCommand(path, flags),
        status: envelope.status,
        outcome: envelope.status === 'passed' ? outcome(envelope.data) : envelope.reason ?? envelope.status,
        ...(envelope.runId ? { runId: envelope.runId } : {}),
        ...(envelope.logPath ? { logPath: envelope.logPath } : {}),
        ...(envelope.artifactPath ?? envelope.diffPath ? { artifactPath: envelope.artifactPath ?? envelope.diffPath } : {}),
        ...(envelope.durationMs === undefined ? {} : { durationMs: envelope.durationMs }),
        ...(envelope.debugCommand ? { debugCommand: envelope.debugCommand } : {}),
      });
      if (field<boolean>(envelope.data, 'applied')) applied = true;
      if (envelope.status !== 'passed') {
        const reason = [envelope.failedStep, envelope.reason ?? envelope.status].filter(Boolean).join(': ');
        return yield* Effect.fail(new OperationOutcomeError(envelope.status, `${name}: ${reason}`, {
          missing: envelope.missing ?? [],
          debug: { operation, input: input_ },
        }));
      }
      return envelope;
    }), { debug: { operation, input: input_ } });
  });

  const result = (status: OperationResult['status'], extra: Data = {}): OperationResult => ({
    status,
    ...(pending[0] ? { reason: `${pending[0].step}: ${pending[0].reason}` } : {}),
    data: { applied, from: input.from, to: input.to, steps: reports, pending, ...extra },
  });

  const stop = (remaining: readonly string[], series?: string): OperationResult => {
    for (const name of remaining) context.steps.skip(name, `Waiting for: ${pending[0]!.next}`);
    return result('manual_required', { ...(series ? { series } : {}), next: pending[0]!.next });
  };

  const maintain = Effect.fn('ops-cli.version.maintain')(function* (): Effect.fn.Return<OperationResult, unknown> {
    const inspected = yield* step('inspect', ['version', 'inspect'], { card: input.card }, (data) => (
      `${field<string>(data, 'formalName') ?? 'card'}: chara/ccv3 agree ${String(field(data, 'payloadsAgree'))}`
    ));
    const extract = yield* step('extract', ['version', 'extract'], {
      card: input.card, version: input.to, series: input.series, apply: input.apply,
    }, (data) => `source ${field<{ state: string }>(data, 'source')?.state}, cover ${field<{ state: string }>(data, 'cover')?.state}`);
    const sourceState = field<{ state: string }>(extract.data, 'source')?.state;
    // Until the source is saved, later read steps compare the supplied card itself.
    const target: StepFlags = sourceState === 'reused' || (input.apply && sourceState === 'created') ? { to: input.to } : { card: input.card };

    yield* step('diff', ['version', 'diff'], { from: input.from, ...target }, (data) => (
      `worldbook ${counts(field(data, 'worldbook'))}, regex ${counts(field(data, 'regex'))}`
    ));
    const compatibility = yield* step('compatibility-check', ['version', 'compatibility', 'check'], {
      from: input.from, ...target, reviewed: input.reviewed,
    }, (data) => `${field<readonly string[]>(data, 'passed')?.length ?? 0} mechanical checks passed; review ${
      field<boolean>(data, 'reviewPending') ? 'pending' : field<boolean>(data, 'reviewAccepted') ? 'accepted' : 'not needed'
    }`);
    if (field<boolean>(compatibility.data, 'reviewPending')) {
      const items = (field<readonly Readonly<{ name: string; detail: string }>[]>(compatibility.data, 'review') ?? [])
        .map(({ name, detail }) => `${name}: ${detail}`);
      pending.push({
        step: 'compatibility-check',
        reason: 'Content or protocol changes need review before the card inherits its reviewed identities and capabilities',
        items,
        next: `Review ${compatibility.artifactPath ?? 'the compatibility report'}, bind or accept the facts, then ${
          bumpCommand({ reviewed: field<string>(compatibility.data, 'reviewDigest') })
        }`,
      });
      return stop(['register', 'images-refresh', ...AFTER_REGISTRATION]);
    }

    const register = yield* step('register', ['version', 'register'], {
      version: input.to, from: input.from, series: input.series, formalName: field<string>(inspected.data, 'formalName'), apply: input.apply,
    }, (data) => {
      const changes = field<readonly string[]>(data, 'changes') ?? [];
      return changes.length > 0 ? changes.join('; ') : 'reused: already registered and selected';
    });
    const series = field<string>(register.data, 'series') ?? input.series;

    let imageSync: string | undefined;
    if (input.images) {
      const images = yield* step('images-refresh', ['version', 'images', 'refresh'], {
        series, file: input.images, revision: input.imagesRevision, apply: input.apply,
      }, (data) => `snapshot ${field<string>(data, 'state')}, managed images ${field<string>(data, 'managedImages')}`);
      imageSync = field<string>(images.data, 'next');
    } else {
      context.steps.skip('images-refresh', 'No candidate snapshot (--images): images.json and managed images are reused without a CDN or source sweep');
    }

    if (!input.apply) {
      for (const name of AFTER_REGISTRATION) context.steps.skip(name, 'Plan only: they depend on the registration --apply writes');
      return result('passed', { series, next: bumpCommand({ apply: true }) });
    }

    yield* step('generate', ['version', 'generate'], { apply: true }, (data) => (
      field<boolean>(data, 'applied') ? `wrote ${field<readonly unknown[]>(data, 'pending')?.length ?? 0} artifact(s)` : 'reused: every artifact current'
    ));
    const inputs = yield* step('build-inputs', ['version', 'build'], {}, (data) => (
      !field<boolean>(data, 'ready') ? 'catalog inputs are uncommitted'
      : field<string>(data, 'sourceDateEpoch') ? 'explicit SOURCE_DATE_EPOCH' : 'catalog inputs are committed'
    ));
    if (!field<boolean>(inputs.data, 'ready')) {
      pending.push({
        step: 'build-inputs',
        reason: 'The catalog timestamp is the newest input commit time, so the inputs must be committed before the final generation',
        items: field<readonly string[]>(inputs.data, 'uncommitted') ?? [],
        next: `Commit the listed inputs with the registration and generated Manifests, then ${bumpCommand()}`,
      });
      return stop(['summaries-update', 'build', 'validate'], series);
    }

    const summaries = yield* step('summaries-update', ['version', 'summaries', 'update'], { series, apply: true }, (data) => (
      Object.entries(field<Readonly<Record<string, number>>>(data, 'counts') ?? {}).map(([action, count]) => `${count} ${action}`).join(', ')
    ));
    const pendingSummaries = field<readonly string[]>(summaries.data, 'pending') ?? [];
    if (pendingSummaries.length > 0) {
      pending.push({
        step: 'summaries-update',
        reason: `${pendingSummaries.length} term summaries need reviewed text`,
        items: pendingSummaries,
        next: `daoyuan version summaries update --series ${series} --reviewed <file> --apply (or --llm with explicit authorization), then ${bumpCommand()}`,
      });
      return stop(['build', 'validate'], series);
    }

    yield* step('build', ['version', 'build'], { apply: true }, (data) => `${field<number>(data, 'changedFiles') ?? 0} generated file(s) changed`);
    const validation = yield* step('validate', ['version', 'validate'], { version: input.to }, (data) => (
      `${field<readonly string[]>(data, 'passed')?.length ?? 0} checks passed`
    ));
    return result('passed', {
      series,
      next: [
        'Review and commit the generated changes',
        ...(imageSync ? [`${imageSync} (plan, then --apply with authorization)`] : []),
        ...(field<readonly string[]>(validation.data, 'requiredGates') ?? []),
      ],
    });
  });

  return yield* maintain().pipe(Effect.catchIf(
    (error): error is OperationOutcomeError => error instanceof OperationOutcomeError,
    // A failed step keeps the completed steps' reports in the envelope; its debugCommand is that step.
    (error) => Effect.succeed<OperationResult>({
      status: error.status, reason: error.message, data: { applied, from: input.from, to: input.to, steps: reports, pending },
    }),
  ));
}));
