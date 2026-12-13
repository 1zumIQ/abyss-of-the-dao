import { defineOperation } from '../../kernel/operation';
import { provisionContext } from '../../kernel/provision-context';
import { versionExtractContract } from './contract';
import { compactInspection } from './shared';
import * as Effect from 'effect/Effect';
import { awaitPort, portStep } from '@daoyuan/effect-kit/ports';
import { step } from '../../kernel/step';

/**
 * Saves the exact decoded source and the metadata-free cover. An existing
 * source with the same bytes is reused; one with different bytes is a
 * historical input and fails instead of being overwritten.
 */
export default defineOperation(versionExtractContract, Effect.fn('ops-cli.version.extract')(function* (input, context) {
  const extraction = yield* step(context, input.apply ? 'extract-card' : 'plan-extract', portStep(() => context.subject.provision.extract({
    cardPath: input.card,
    coreVersion: input.version,
    ...(input.series ? { series: input.series } : {}),
    apply: input.apply,
  }, provisionContext(context))));
  const artifactPath = yield* awaitPort(context.artifacts.writeJson('provenance.json', extraction.provenance));
  const writes = [extraction.source, extraction.cover].filter(({ state }) => state === 'created' || state === 'updated');
  const data = {
    applied: input.apply && writes.length > 0,
    coreVersion: extraction.coreVersion,
    series: extraction.series,
    source: extraction.source,
    cover: extraction.cover,
    reused: [extraction.source, extraction.cover].filter(({ state }) => state === 'reused').map(({ path }) => path),
    inspection: compactInspection(extraction.inspection),
  };
  if (extraction.inspection.problems.length > 0 || extraction.source.state === 'unavailable') {
    return {
      status: 'failed',
      reason: `The card cannot be used as an exact source: ${extraction.inspection.problems.join('; ') || 'no source payload'}`,
      artifactPath,
      data,
    };
  }
  if (extraction.source.state === 'conflict') {
    return {
      status: 'failed',
      reason: `${extraction.source.path} already holds different bytes; exact historical sources are never overwritten. Register the card under its own exact version`,
      artifactPath,
      data,
    };
  }
  return { status: 'passed', artifactPath, data };
}));
