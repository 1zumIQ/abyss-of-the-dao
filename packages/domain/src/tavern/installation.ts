import { injectionId, isCardOwner, workshopPackageTypeOf } from '@daoyuan/content/workshop-identity';
import { mvuScopeSchema } from '@daoyuan/domain/entry-content/kind-content';
import { canonicalJsonEquals } from '@daoyuan/schema/canonical-json';
import type { BuiltinMembership, WorkshopTavernApplyPlan, WorkshopTavernReplacementRecordV1 } from './contracts';

type Target = WorkshopTavernApplyPlan['target'];
type ReleaseCoordinate = Pick<Target['packages'][number]['release'], 'packageId' | 'version'>;
type MvuScope = typeof mvuScopeSchema.options[number];

/** Project exactly the recorded membership for capture, planning, comparison and readback. */
export function builtinMembership(value: BuiltinMembership | null | undefined) {
  return value?.installedBuiltinDlcs ? {
    installedBuiltinDlcs: value.installedBuiltinDlcs,
    ...(value.automaticBuiltinDlcs?.length && { automaticBuiltinDlcs: value.automaticBuiltinDlcs }),
    ...(value.excludedBuiltinDlcs && { excludedBuiltinDlcs: value.excludedBuiltinDlcs }),
    ...(value.coreVersion && { coreVersion: value.coreVersion }),
  } : null;
}

function mvuSuffix(scope: MvuScope): string {
  return `[mvu_${scope}]`;
}

const mvuSuffixes = mvuScopeSchema.options.map(scope => ({ scope, suffix: mvuSuffix(scope) }));

/** Only the installed Worldbook title carries the delivery marker. */
export function formatWorkshopTavernWorldbookEntryName(
  release: ReleaseCoordinate,
  packageDisplayName: string,
  displayName: string,
  scope: MvuScope | undefined,
): string {
  const packageType = workshopPackageTypeOf(release.packageId);
  if (packageType === undefined) throw new TypeError('Expected a decoded Workshop entry identity');
  const title = `[${packageType.toUpperCase()}][${packageDisplayName}][${release.version}][${displayName}]`;
  return scope === undefined ? title : title + mvuSuffix(scope);
}

/** After ownership is established, only an exact generated title can retain a scope without the archive. */
export function retainedWorldbookMvuScope(
  release: ReleaseCoordinate,
  packageDisplayName: string,
  displayName: string,
  name: string | undefined,
): MvuScope | undefined {
  if (name === undefined) return undefined;
  for (const { scope, suffix } of mvuSuffixes) {
    if (name.endsWith(suffix) && name === formatWorkshopTavernWorldbookEntryName(
      release, packageDisplayName, displayName, scope,
    )) return scope;
  }
  return undefined;
}

/** Built-in injection follows the card. Historical installations can instead carry an external release. */
export function installationInjectionVersion(
  coreVersion: string | undefined,
  membership: readonly string[] | undefined,
  releases: readonly ReleaseCoordinate[],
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
