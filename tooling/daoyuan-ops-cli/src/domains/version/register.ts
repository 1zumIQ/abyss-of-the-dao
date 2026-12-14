import { defineOperation } from '../../kernel/operation';
import { provisionContext } from '../../kernel/provision-context';
import { versionRegisterContract } from './contract';
import * as Effect from 'effect/Effect';
import { portStep } from '@daoyuan/effect-kit/ports';
import { step } from '../../kernel/step';

const capability = (value: 'true' | 'false' | undefined) => (value === undefined ? undefined : value === 'true');

/** One deterministic edit of `VERSION_DEFINITIONS`; an already registered card changes nothing. */
export default defineOperation(versionRegisterContract, Effect.fn('ops-cli.version.register')(function* (input, context) {
  const characterPools = capability(input.characterPools);
  const opening = capability(input.opening);
  const result = yield* step(context, input.apply ? 'register' : 'plan-register', portStep(() => context.subject.provision.register({
    coreVersion: input.version,
    ...(input.from ? { from: input.from } : {}),
    ...(input.series ? { series: input.series } : {}),
    ...(input.label ? { label: input.label } : {}),
    ...(input.formalName ? { formalName: input.formalName } : {}),
    ...(input.aliases ? { aliases: input.aliases } : {}),
    ...(input.profile ? { profile: input.profile } : {}),
    ...(input.inheritsFrom ? { inheritsFrom: input.inheritsFrom } : {}),
    ...(characterPools === undefined ? {} : { characterPools }),
    ...(opening === undefined ? {} : { opening }),
    keepSelection: input.keepSelection,
    publish: input.publish,
    makeDefault: input.default,
    termIndexLatest: input.termIndexLatest,
    apply: input.apply,
  }, provisionContext(context))));
  return {
    status: 'passed',
    data: {
      applied: result.written,
      series: result.series,
      path: result.path,
      changes: result.changes,
      reused: result.reused,
      card: result.card,
      ...(result.changes.length > 0 && !input.apply ? { next: 'Rerun with --apply to write VERSION_DEFINITIONS' } : {}),
    },
  };
}));
