import { injectionForCard, injectionId } from '@daoyuan/content/workshop-identity';
import { DAOYUAN_CORE_ID, matchesBuiltinBinding, type CardBuiltinEntry } from '@daoyuan/domain/card-manifest';
import {
  WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT, workshopCharacterPoolLegacyReplaceStrings,
  workshopCharacterPoolFindRegex,
} from '@daoyuan/domain/tavern/character-regex-contract';
import { workshopEntryPatchTargetKey, type WorkshopEntryPatchJson } from '@daoyuan/domain/entry-patch';

import type { LocalCardManifestBindingV1 } from './card-manifest-binding';
import type { InstalledContentComparison } from './installed-content';
import { previewerEntryKind } from './kinds';
import { workshopEntriesById } from '@daoyuan/domain/entry-content/facts';
import type { LocalSnapshotV1 } from './local-snapshot';

const poolSlots = new Map<string, number>(
  WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.members.map(({ sourceEntryId }, slot) => [sourceEntryId, slot]),
);

/**
 * The bodies injection's reviewed templates leave in one pool slot whose
 * controlled Regex is otherwise `base`: each current or superseded template
 * of the owner version, with the reviewed global find expression or the
 * card's own. Runtimes of every era wrote these in place; any other
 * difference is an edit.
 */
function poolTemplateBodies(
  ownerVersion: string,
  entryId: string,
  base: WorkshopEntryPatchJson | null,
  cardFind: WorkshopEntryPatchJson | undefined,
): readonly WorkshopEntryPatchJson[] {
  const slot = poolSlots.get(entryId);
  if (slot === undefined || !base || typeof base !== 'object' || Array.isArray(base)) return [];
  const finds = [workshopCharacterPoolFindRegex(WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.members[slot]!.slot)];
  if (typeof cardFind === 'string' && cardFind !== finds[0]) finds.push(cardFind);
  return workshopCharacterPoolLegacyReplaceStrings(ownerVersion, slot)
    .flatMap(replaceString => finds.map(findRegex => ({ ...base, findRegex, replaceString })));
}

/**
 * The pool slots whose capture may hold a historical injection effect: the
 * card offers injection and the captured Ledger records neither built-in
 * membership, an external injection provider nor a replacement of the slot,
 * while the captured Regex differs from the card. Runtimes before the Ledger
 * recorded pool patches wrote injection's template in place, so only the
 * verified original can tell that effect from an edit. These are the only
 * slots whose original is needed for it.
 */
export function historicalInjectionCandidates(
  binding: LocalCardManifestBindingV1 | null,
  snapshot: LocalSnapshotV1 | null,
): readonly string[] {
  if (binding?.status !== 'exact' || !snapshot || !injectionForCard(binding.coreVersion)) return [];
  const installation = snapshot.tavern?.installation;
  if (installation?.installedBuiltinDlcs !== undefined
    || installation?.packages.some(({ packageId }) => packageId === injectionId)) return [];
  const recorded = new Set((installation?.replacements ?? []).map(({ target }) => workshopEntryPatchTargetKey(target)));
  return binding.entries.flatMap(({ entryId, kind, status }) => (
    kind === 'regex' && status === 'modified' && poolSlots.has(entryId)
      && !recorded.has(workshopEntryPatchTargetKey({ packageId: DAOYUAN_CORE_ID, entryId }))
      ? [entryId] : []));
}

/** What the installed configuration records for one built-in target, when a provider is recorded. */
export type RecordedCoreContent = Readonly<{
  content: WorkshopEntryPatchJson;
  ownerVersion: string;
  declarations: readonly Readonly<{ packageId: string }>[];
}>;

/** The captured record of a located built-in entry, by its kind's source. */
export function capturedBuiltinRecord(
  entry: CardBuiltinEntry,
  snapshot: LocalSnapshotV1,
  sourceIndex: number | null | undefined,
) {
  if (sourceIndex == null) return null;
  const source = previewerEntryKind(entry.kind).source;
  const projection = source.projections(snapshot)[sourceIndex];
  if (!projection?.locator || projection.enabled === null) return null;
  return {
    ...projection.locator,
    enabled: projection.enabled,
    identity: projection.contentIdentity,
    managed: entry.kind === 'script' && source.managed(snapshot, sourceIndex) !== null,
  };
}

/**
 * One source per capture. Verified document originals take precedence, even
 * after a local edit. A capture can supply only an exact original.
 */
export function createLocalPreviewCoreReplacementSource(
  binding: LocalCardManifestBindingV1 | null,
  snapshot: LocalSnapshotV1 | null,
  verified: ReadonlyMap<string, WorkshopEntryPatchJson> = new Map(),
  history: ReadonlyMap<string, ReadonlyMap<string, WorkshopEntryPatchJson>> = new Map(),
) {
  if (binding?.status !== 'exact' || !snapshot) return null;
  const definitions = workshopEntriesById(binding.manifest.entries);
  const bindings = workshopEntriesById(binding.entries);
  const restored = new Map<string, WorkshopEntryPatchJson | null>();
  const version = binding.coreVersion;
  const candidates = historicalInjectionCandidates(binding, snapshot);
  let effects: readonly string[] | undefined;

  function compare(entryId: string, expected: WorkshopEntryPatchJson) {
    const entry = definitions.get(entryId);
    const index = bindings.get(entryId)?.sourceIndex;
    return entry && index != null ? compareLocalPreviewCoreContent(entry, snapshot!, index, expected) : null;
  }
  function original(entryId: string): WorkshopEntryPatchJson | null {
    const entry = definitions.get(entryId);
    if (!entry) return null;
    const published = verified.get(entryId);
    if (published !== undefined) return published;
    if (restored.has(entryId)) return restored.get(entryId)!;
    const located = bindings.get(entryId);
    const capture = located?.status === 'exact' ? capturedBuiltinRecord(entry, snapshot!, located.sourceIndex) : null;
    const exact = capture && matchesBuiltinBinding(entry.sourceBinding, capture) ? capture : null;
    const value = previewerEntryKind(entry.kind).core?.original(entry, exact) ?? null;
    restored.set(entryId, value);
    return value;
  }
  /** Whether the capture holds injection's reviewed template on `base`. */
  function holdsPoolTemplate(entryId: string, ownerVersion: string, base: WorkshopEntryPatchJson | null) {
    const card = original(entryId);
    const cardFind = card && typeof card === 'object' && !Array.isArray(card) ? card.findRegex : undefined;
    return poolTemplateBodies(ownerVersion, entryId, base, cardFind).some(body => compare(entryId, body) === 'exact');
  }
  /** The pool slots that hold a historical injection effect no recorded provider explains. */
  function historicalInjections(): readonly string[] {
    effects ??= Object.freeze(candidates.filter(entryId => holdsPoolTemplate(entryId, version, original(entryId))));
    return effects;
  }

  return Object.freeze({
    version,
    preinstalledDlcs: binding.manifest.preinstalledDlcs,
    definitions,
    verified,
    history,
    canReplace(entryId: string) {
      const entry = definitions.get(entryId);
      const record = entry && capturedBuiltinRecord(entry, snapshot, bindings.get(entryId)?.sourceIndex);
      return !!record && matchesBuiltinBinding(entry.sourceBinding, record);
    },
    observed(entryId: string) {
      const entry = definitions.get(entryId);
      const capture = entry && capturedBuiltinRecord(entry, snapshot, bindings.get(entryId)?.sourceIndex);
      if (!capture || !entry || entry.kind === 'script') return;
      const { identity, sourceName } = capture;
      if (identity.kind === 'tavern-observable') return { sourceName, observable: identity.value };
      try {
        const observable = previewerEntryKind(entry.kind).tavern!.observable(identity.value);
        return { sourceName, observable };
      } catch {
        // A malformed file record cannot prove a usable injection body.
        return;
      }
    },
    compare,
    original,
    historicalInjections,
    /**
     * How the capture of a built-in target compares with what the installed
     * configuration expects of it: the recorded provider result, or the
     * original when no provider is recorded. Injection's reviewed templates
     * in a pool slot are no local edit where a recorded injection declaration
     * or a historical injection effect explains them. Null when no expected
     * content is known or its kind cannot compare.
     */
    observe(entryId: string, recorded?: RecordedCoreContent): InstalledContentComparison | null {
      const expected = recorded ? recorded.content : original(entryId);
      const comparison = expected === null ? null : compare(entryId, expected);
      if (comparison !== 'modified') return comparison;
      const explained = recorded
        ? recorded.declarations.some(({ packageId }) => packageId === injectionId)
          && holdsPoolTemplate(entryId, recorded.ownerVersion, recorded.content)
        : historicalInjections().includes(entryId);
      return explained ? 'exact' : comparison;
    },
  });
}

/**
 * How a captured built-in record compares to an installed replacement's
 * expected content, judged on controlled content only: the native switch and
 * unmanaged host metadata never count. Null when its kind cannot compare.
 */
export function compareLocalPreviewCoreContent(
  entry: CardBuiltinEntry,
  snapshot: LocalSnapshotV1,
  sourceIndex: number,
  expected: WorkshopEntryPatchJson,
) {
  const capture = capturedBuiltinRecord(entry, snapshot, sourceIndex);
  return capture === null ? null : previewerEntryKind(entry.kind).core?.compare(capture.identity, expected) ?? null;
}
