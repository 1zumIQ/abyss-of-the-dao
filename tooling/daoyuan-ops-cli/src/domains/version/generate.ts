import { defineOperation } from '../../kernel/operation';
import { provisionContext } from '../../kernel/provision-context';
import { versionGenerateContract } from './contract';
import * as Effect from 'effect/Effect';
import { portStep } from '@daoyuan/effect-kit/ports';
import { step } from '../../kernel/step';

/**
 * Regenerates the owners' version projections. A new card adds Manifests;
 * an existing exact card's Manifest changing means its reviewed facts or
 * source changed, so it is refused unless named in `--allow-historical`.
 */
export default defineOperation(versionGenerateContract, Effect.fn('ops-cli.version.generate')(function* (input, context) {
  const cards = context.subject.provision;
  const plan = yield* step(context, 'plan-artifacts', portStep(() => cards.planArtifacts(provisionContext(context))));
  const pending = plan.filter(({ state }) => state !== 'current');
  const historical = pending.filter(({ state, coreVersion }) => state === 'stale' && coreVersion !== undefined
    && !(input.allowHistorical ?? []).includes(coreVersion));
  const data = {
    applied: false,
    current: plan.length - pending.length,
    pending: pending.map(({ label, state, path }) => ({ label, state, path })),
    historical: historical.map(({ coreVersion }) => coreVersion!),
  };
  if (historical.length > 0) {
    return {
      status: 'failed',
      reason: `Generation would rewrite historical Manifest(s) ${data.historical.join(', ')}; review the change and pass --allow-historical only when it is intended`,
      data,
    };
  }
  if (pending.length === 0) {
    context.steps.skip('write-artifacts', 'Every generated artifact is current');
    return { status: 'passed', data };
  }
  if (!input.apply) {
    context.steps.skip('write-artifacts', 'Plan only: rerun with --apply to write the pending artifacts');
    return { status: 'passed', data };
  }
  yield* step(context, 'write-artifacts', portStep(() => cards.writeArtifacts(provisionContext(context))));
  const after = yield* step(context, 'verify-artifacts', portStep(() => cards.planArtifacts(provisionContext(context))));
  const stale = after.filter(({ state }) => state !== 'current');
  if (stale.length > 0) {
    return { status: 'failed', reason: `Artifacts are still stale after generation: ${stale.map(({ label }) => label).join(', ')}`, data };
  }
  return { status: 'passed', data: { ...data, applied: true } };
}));
