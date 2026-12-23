import semver from 'semver';
import { VERSION_DEFINITIONS } from '@daoyuan/content/versioning/cards';
import { versionDefinitionsSchema } from '@daoyuan/data/version-definitions';
import { seriesForCoreVersion } from '@daoyuan/data/version-registration';

export function stagedDefinitions() {
  return versionDefinitionsSchema.parse(VERSION_DEFINITIONS);
}

/**
 * Versions one step past the newest registered card, so staging tests keep
 * working after real releases register the versions they used to hard-code.
 */
export function unregisteredVersions(definitions = stagedDefinitions()) {
  const newest = semver.rsort(definitions.cards.map(({ coreVersion }) => coreVersion))[0]!;
  const card = definitions.cards.find(({ coreVersion }) => coreVersion === newest)!;
  const next = (release: 'patch' | 'minor') => semver.inc(newest, release)!;
  return {
    /** The newest registered card and the series it belongs to. */
    newest: { coreVersion: newest, series: card.catalogVersion },
    /** The next patch in the newest card's series. */
    patch: { coreVersion: next('patch'), series: card.catalogVersion },
    /** The first card of the next, still unregistered, series. */
    series: { coreVersion: next('minor'), ...seriesForCoreVersion(next('minor')) },
  };
}
