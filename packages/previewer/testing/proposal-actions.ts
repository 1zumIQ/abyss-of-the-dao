import { DAOYUAN_CORE_ID } from '@daoyuan/domain/card-manifest';
import { workshopEntryPatchTargetKey } from '@daoyuan/domain/entry-patch';
import {
  commitLocalPreviewProposal,
  evaluateLocalPreviewSelection,
  prepareLocalPreviewProposalActionV1,
  previewDirectSwitch,
  type LocalPreviewExactReleaseV1,
  type LocalPreviewProposalActionV1,
  type LocalPreviewProposalStateV1,
  type LocalPreviewReleaseDefaultsResultV1,
  type LocalPreviewResolvedPackageSelectionV1,
  type LocalPreviewResolverPortV1,
} from '@daoyuan/previewer/domain/proposal';

/** The defaults the selected ReleaseDocuments would give, without the documents. */
export type ReleaseDefaultsFixture = Readonly<{
  hydrate(selections: readonly LocalPreviewResolvedPackageSelectionV1[]): Promise<
    | Extract<LocalPreviewReleaseDefaultsResultV1, { status: 'incomplete' }>
    | Readonly<{
      status: 'complete';
      releases: readonly LocalPreviewExactReleaseV1[];
      /** Built-in entries whose selected patches change their author default. */
      coreDefaults?: readonly Readonly<{ entryId: string; defaultEnabled: boolean }>[];
    }>
  >;
}>;

/** Pins the release's exact version, as choosing it does. */
export function pinRelease(
  { entries: _entries, ...selection }: LocalPreviewExactReleaseV1,
): Extract<LocalPreviewProposalActionV1, { kind: 'pin-package' }> {
  return { kind: 'pin-package', selection };
}

/** Prepares, evaluates and commits one action, as the Worker does around its document reads. */
export async function commitProposalAction(
  state: LocalPreviewProposalStateV1,
  { releaseDefaults, ...input }: Readonly<{
    actionId: string;
    action: LocalPreviewProposalActionV1;
    resolver: LocalPreviewResolverPortV1;
    releaseDefaults: ReleaseDefaultsFixture;
  }>,
): Promise<LocalPreviewProposalStateV1> {
  const prepared = await prepareLocalPreviewProposalActionV1(state, input);
  const defaults = prepared.result.status === 'resolved'
    ? await releaseDefaults.hydrate(prepared.result.packages)
    : null;
  return commitLocalPreviewProposal(state, prepared.actionId, evaluateLocalPreviewSelection(prepared,
    defaults?.status === 'complete' ? {
      status: 'complete',
      releases: defaults.releases,
      defaults: new Map((defaults.coreDefaults ?? []).map(({ entryId, defaultEnabled }) => (
        [workshopEntryPatchTargetKey({ packageId: DAOYUAN_CORE_ID, entryId }), defaultEnabled]))),
    } : defaults));
}

/** Commits one switch edit, which needs no solve. */
export function commitDirectSwitch(
  state: LocalPreviewProposalStateV1,
  input: Parameters<typeof previewDirectSwitch>[1],
): LocalPreviewProposalStateV1 {
  return commitLocalPreviewProposal(state, input.actionId, previewDirectSwitch(state, input));
}
