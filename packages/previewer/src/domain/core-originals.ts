import { declaresInjection, injectionForCard, injectionId } from '@daoyuan/content/workshop-identity';
import { DAOYUAN_CORE_ID, matchesBuiltinBinding, type CardBuiltinEntry } from '@daoyuan/domain/card-manifest';
import {
  WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT, workshopCharacterPoolLegacyReplaceStrings,
  workshopCharacterPoolFindRegex,
} from '@daoyuan/domain/tavern/character-regex-contract';
import type { WorkshopControlledBody } from '@daoyuan/domain/entry-content';
import { workshopEntryPatchTargetKey, type WorkshopEntryPatchJson } from '@daoyuan/domain/entry-patch';

import type { CardOriginalsLoadFailureReason } from '@daoyuan/card-data/card-originals';
import type { LocalCardManifestBindingV1 } from './card-manifest-binding';
import { capturedDirectoryInjection, staticDirectoryEntries } from './directory-injection';
import { matchesInstalledContent, type InstalledContentComparison } from './installed-content';
import { previewerEntryKind } from './kinds';
import { workshopEntriesById } from '@daoyuan/domain/entry-content/facts';
import type { WorkshopTavernObservableEntryV2 } from '@daoyuan/domain/tavern';
import { canonicalizeJson, safeCanonicalJsonEquals } from '@daoyuan/schema/canonical-json';
import type { LocalSnapshotV1 } from './local-snapshot';
import type { LocalPreviewContentChange } from './package-release-content';
import { projectWorkshopTavernObservableToDistinctContent } from './tavern-content-compatibility';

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
 * The DaoYuan Phone originals whose own startup enables their button group,
 * by the published hash of the whole script: 5.5.0 to 5.5.4, then 5.5.5 to
 * 5.5.7. They ship the group disabled and load the Phone's latest release,
 * which since 1.3.20 lists both buttons and enables the group. 5.4 pins an
 * older release and 5.6 ships the group enabled, so neither belongs here.
 */
const phoneStartup = {
  originals: new Set<string>([
    'sha256:da133114c262c934596ec5f0ebc86b49e8573b6d2d908e3447b55d1d4630c608',
    'sha256:fabbe1e19b033396c771279d66cd8e09f03030bc2b821944093441674b5e047b',
  ]),
  buttons: ['開啟小手機', '鯨魚娘開關'],
};

type ScriptBody = WorkshopControlledBody<'script'>;

/** The group startup leaves: listed Phone buttons are shown and missing ones appended. */
function startedPhoneButton({ buttons }: ScriptBody['button']): ScriptBody['button'] {
  const listed = new Set(buttons.map(({ name }) => name));
  return { enabled: true, buttons: [
    ...buttons.map(button => phoneStartup.buttons.includes(button.name) ? { ...button, visible: true } : button),
    ...phoneStartup.buttons.filter(name => !listed.has(name)).map(name => ({ name, visible: true })),
  ] };
}

/**
 * The pool slots whose capture may hold a historical injection effect: the
 * card offers injection and the captured Ledger records neither built-in
 * membership, an external injection provider nor a replacement of the slot,
 * while the captured Regex differs from the card. Runtimes before the Ledger
 * recorded pool patches wrote injection's template in place, so only the
 * verified original can tell that effect from an edit. These are the only
 * slots whose original is needed for it. Directory reads left without their
 * records are no installation to keep or remove: they are recorded again as
 * a suggestion that covers the slots too, and declining it changes neither.
 */
export function historicalInjectionCandidates(
  binding: LocalCardManifestBindingV1 | null,
  snapshot: LocalSnapshotV1 | null,
): readonly string[] {
  if (binding?.status !== 'exact' || !snapshot || !injectionForCard(binding.coreVersion)) return [];
  const installation = snapshot.tavern?.installation;
  if (installation?.installedBuiltinDlcs !== undefined
    || installation?.packages.some(({ packageId }) => packageId === injectionId)
    || capturedDirectoryInjection(binding, snapshot)?.recovery === 'record') return [];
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

function fieldText(value: unknown): string {
  if (typeof value === 'string') return value;
  // Sorted keys, so a reordered object shows only what changed.
  return value === undefined ? '' : JSON.stringify(JSON.parse(canonicalizeJson(value)), null, 2);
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
  /** Set when the last read of published originals failed, so an absent one is only unread. */
  unavailable: Readonly<{ reason: CardOriginalsLoadFailureReason; failureId: string }> | null = null,
) {
  if (binding?.status !== 'exact' || !snapshot) return null;
  const definitions = workshopEntriesById(binding.manifest.entries);
  const bindings = workshopEntriesById(binding.entries);
  const restored = new Map<string, WorkshopEntryPatchJson | null>();
  const version = binding.coreVersion;
  const candidates = historicalInjectionCandidates(binding, snapshot);
  let effects: readonly string[] | undefined;
  let edits: readonly string[] | undefined;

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
  /**
   * Whether the Phone's startup explains the capture: `expected` keeps the
   * original code, the button group is exactly what startup makes of the
   * expected one, and nothing else differs.
   */
  function holdsPhoneStartup(entryId: string, expected: WorkshopEntryPatchJson) {
    const entry = definitions.get(entryId);
    const index = bindings.get(entryId)?.sourceIndex;
    if (!entry || index == null || !phoneStartup.originals.has(entry.sourceBinding.contentHash)) return false;
    const script = expected as ScriptBody;
    const button = startedPhoneButton(script.button);
    return script.content === (original(entryId) as ScriptBody | null)?.content
      && safeCanonicalJsonEquals(snapshot!.projection.scripts[index]?.contentIdentity.value.button, button)
      && matchesInstalledContent(compare(entryId, { ...script, button }));
  }
  /** The pool slots that hold a historical injection effect no recorded provider explains. */
  function historicalInjections(): readonly string[] {
    effects ??= Object.freeze(candidates.filter(entryId => holdsPoolTemplate(entryId, version, original(entryId))));
    return effects;
  }

  function canReplace(entryId: string) {
    const entry = definitions.get(entryId);
    const record = entry && capturedBuiltinRecord(entry, snapshot!, bindings.get(entryId)?.sourceIndex);
    return !!record && matchesBuiltinBinding(entry.sourceBinding, record);
  }
  /**
   * How the capture of a built-in target compares with what the installed
   * configuration expects of it: the recorded provider result, or the
   * original when no provider is recorded. Injection's reviewed templates
   * in a pool slot are no local edit where a recorded injection declaration
   * or a historical injection effect explains them, and the button group the
   * Phone enables at startup is runtime state. Null when no expected content
   * is known or its kind cannot compare.
   */
  function observe(entryId: string, recorded?: RecordedCoreContent): InstalledContentComparison | null {
    const expected = recorded ? recorded.content : original(entryId);
    if (expected === null) return null;
    const comparison = compare(entryId, expected);
    if (comparison !== 'modified') return comparison;
    if (holdsPhoneStartup(entryId, expected)) return 'runtime-only';
    const explained = recorded
      ? declaresInjection(recorded.declarations)
        && holdsPoolTemplate(entryId, recorded.ownerVersion, recorded.content)
      : historicalInjections().includes(entryId);
    return explained ? 'exact' : comparison;
  }

  return Object.freeze({
    version,
    preinstalledDlcs: binding.manifest.preinstalledDlcs,
    staticDirectories: staticDirectoryEntries(binding.manifest),
    definitions,
    verified,
    history,
    unavailable,
    canReplace,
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
    directoryInjection: () => capturedDirectoryInjection(binding, snapshot),
    observe,
    /**
     * The entries whose captured content differs from the original while UID,
     * title and ownership still identify one record, so a restore can write
     * the original in place. An original that has not been read yet counts:
     * the restore reads and verifies it.
     */
    modifiedEntries(): readonly string[] {
      edits ??= Object.freeze(binding.entries.flatMap(({ entryId, status }) => (
        status === 'modified' && canReplace(entryId)
          && (original(entryId) === null || observe(entryId) === 'modified') ? [entryId] : [])));
      return edits;
    },
    /** The controlled fields writing `expected` over the capture changes, or null when they cannot compare. */
    changes(entryId: string, expected: WorkshopEntryPatchJson): readonly LocalPreviewContentChange[] | null {
      const entry = definitions.get(entryId);
      const capture = entry && capturedBuiltinRecord(entry, snapshot, bindings.get(entryId)?.sourceIndex);
      if (!entry || !capture) return null;
      const kind = previewerEntryKind(entry.kind);
      const sides = kind.core?.comparable(capture.identity, expected);
      if (!sides) return null;
      const fields = (content: unknown) => (kind.tavern
        ? projectWorkshopTavernObservableToDistinctContent({
            kind: kind.source.kind, content,
          } as WorkshopTavernObservableEntryV2)
        : content) as Readonly<Record<string, unknown>>;
      const [observed, next] = [fields(sides.observed), fields(sides.expected)];
      return kind.fields.flatMap(({ key, fieldId }) => (
        safeCanonicalJsonEquals(observed[key], next[key]) ? []
          : [{ fieldId, before: fieldText(observed[key]), after: fieldText(next[key]) }]));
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
  if (capture === null) return null;
  const kind = previewerEntryKind(entry.kind);
  try {
    const sides = kind.core?.comparable(capture.identity, expected);
    return sides ? kind.compareContent(sides.observed, sides.expected) : null;
  } catch {
    // Content that cannot be projected proves neither a match nor an edit.
    return null;
  }
}
