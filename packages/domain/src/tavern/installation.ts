import { injectionId, isCardOwner } from '@daoyuan/content/workshop-identity';
import { canonicalJsonEquals } from '@daoyuan/schema/canonical-json';
import type { WorkshopTavernApplyPlan, WorkshopTavernReplacementRecordV1 } from './contracts';

type Target = WorkshopTavernApplyPlan['target'];

/** Built-in injection follows the card. Historical installations can instead carry an external release. */
export function installationInjectionVersion(
  coreVersion: string | undefined,
  membership: readonly string[] | undefined,
  releases: readonly Pick<Target['packages'][number]['release'], 'packageId' | 'version'>[],
) {
  return membership?.includes(injectionId) ? coreVersion : releases.find(item => item.packageId === injectionId)?.version;
}

/** A card or package upgrade invalidates the provider result recorded on the old original. */
export function replacementOwnerChanged(recorded: string | undefined, ownerVersion: string) {
  return recorded !== undefined && recorded !== ownerVersion;
}

/** Package-only recovery on an unidentified card retains its recorded native patches. */
export function retainedBuiltinReplacement(
  record: Pick<WorkshopTavernReplacementRecordV1, 'target' | 'declarations'>,
  membership: readonly string[],
) {
  return isCardOwner(record.target.packageId)
    && record.declarations.every(({ packageId }) => membership.includes(packageId));
}

export type ReplacementTransition<Content> = Readonly<Pick<Target['replacements'][number], 'write'> & {
  content: Content;
  /** Undefined when the previous installation cannot prove its expected content. */
  sourceContent: Content | undefined;
}>;

/**
 * Return the record to write, or null to preserve the captured record.
 * Both sides project signed content into the same native vocabulary before
 * comparing controlled fields. A switch or unmanaged metadata never counts.
 */
export function replacementWrite<Content, Native>(
  replacement: ReplacementTransition<Content>,
  current: Native | null,
  project: (content: Content) => Native,
  controlled: (record: Native) => unknown,
  restoresSigned = false,
): Native | null {
  const expected = project(replacement.content);
  if (restoresSigned || current === null) return expected;
  const body = controlled(expected);
  if (canonicalJsonEquals(body, controlled(current))) return null;
  if (replacement.write === 'restore' || replacement.sourceContent === undefined) return expected;
  if (replacement.sourceContent === replacement.content) return null;
  return canonicalJsonEquals(body, controlled(project(replacement.sourceContent))) ? null : expected;
}
