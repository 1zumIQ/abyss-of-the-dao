import * as Effect from 'effect/Effect';
import type { WorkshopEntryPatchJson } from '@daoyuan/domain/entry-patch';
import { observableHash, replacementFailure, restoredOriginal, type CoreCapture, type BuiltinOf, type CoreKindOriginal } from './core';
import {
  formatWorkshopManagedEntryMarkerV1,
  projectWorkshopTavernRegexObservableV1,
  projectWorkshopTavernRegexObservableV2,
  workshopTavernObservedRegexSchemaV1,
  type WorkshopTavernObservedRegexV1,
  type WorkshopTavernPlanReleaseV1,
} from '@daoyuan/domain/tavern';
import { projectTavernOriginalToWorkshopEntryContent, projectWorkshopDymodRegexToTavernV2 } from '@daoyuan/rules/tavern-projection';
import {
  preservesWorkshopTavernLedgerRegexV1,
  resolveWorkshopTavernMarkerSourceEntryV1,
  resolveWorkshopTavernUnrecordedLedgerRegexV1,
} from '@daoyuan/rules/tavern-apply';

import {
  entryKey,
  observedRegexEvidence,
  replacementWrites,
  targetMaterializationFailure,
  type ResolvedRegexEntry,
} from '../support';
import type { CapturedHost, TavernRuntimeEntryKind, TavernRuntimeKind, VerifiedEvidence } from './behavior';

type RegexContent = Parameters<typeof projectWorkshopDymodRegexToTavernV2>[0];

function uniqueRegex(
  capture: CoreCapture,
  binding: Readonly<{ sourceId: string; sourceName: string }>,
): WorkshopTavernObservedRegexV1 | null {
  const matches = capture.regexes.filter(({ id }) => id === binding.sourceId);
  return matches.length === 1 && matches[0]!.scriptName === binding.sourceName ? matches[0]! : null;
}

const regexCoreOriginal: CoreKindOriginal<BuiltinOf<'regex'>> = Effect.fn('tavern.controller.core-regex-original')(function* ({
  definition, capture, target, published,
}) {
  const binding = definition.sourceBinding;
  const regex = uniqueRegex(capture, binding);
  if (regex === null) {
    return replacementFailure('replacement-target-unavailable', 'The built-in Regex is not uniquely present', target);
  }
  const record = { kind: 'regex', regex } as const;
  if (published !== undefined) {
    return { original: published, record };
  }
  const stated = definition.tavernRegex;
  // The CardManifest states the Tavern original of some Regex. For another,
  // the captured Regex is its original only while its observable behavior
  // hashes to the manifest's.
  if (stated === undefined && (
    binding.tavernObservableHash === undefined
    || (yield* observableHash(projectWorkshopTavernRegexObservableV1(regex))) !== binding.tavernObservableHash
  )) {
    return replacementFailure(
      'replacement-original-unavailable',
      'The captured built-in Regex is not its published original',
      target,
    );
  }
  const tavernRegex = stated ?? { ...regex, enabled: definition.defaultEnabled };
  return {
    original: restoredOriginal(target, () => projectTavernOriginalToWorkshopEntryContent({ kind: 'regex', tavernRegex })),
    record,
  };
});

export function writtenCoreRegex(regex: WorkshopTavernObservedRegexV1, content: WorkshopEntryPatchJson) {
  return workshopTavernObservedRegexSchemaV1.parse(projectWorkshopDymodRegexToTavernV2(
    content as RegexContent, regex.scriptName, regex.id, regex.enabled,
  ));
}

/** A Regex's behavior apart from its identity and switch: what an in-place replacement controls. */
export function controlledRegex(regex: WorkshopTavernObservedRegexV1): unknown {
  return projectWorkshopTavernRegexObservableV2(regex);
}

function allocateManagedRegexId(
  preferredId: string,
  occupiedIds: Set<string>,
  createRegexId: () => string,
): string {
  if (!occupiedIds.has(preferredId)) {
    occupiedIds.add(preferredId);
    return preferredId;
  }
  for (let attempt = 0; attempt < 32; attempt += 1) {
    const candidate = createRegexId();
    if (!occupiedIds.has(candidate)) {
      occupiedIds.add(candidate);
      return candidate;
    }
  }
  return targetMaterializationFailure(
    'regexes',
    'regex-id-allocation-exhausted',
    'Managed Regex identity allocation is exhausted',
  );
}

/**
 * Adapts the captured Ledger and the verified material to the shared
 * unrecorded Ledger Regex rule; any outcome but a stand-in is no Regex.
 */
function unrecordedLedgerRegex(
  capture: CapturedHost,
  release: WorkshopTavernPlanReleaseV1,
  entryId: string,
  verified: VerifiedEvidence | undefined,
): WorkshopTavernObservedRegexV1 | null {
  const inventory = capture.inventory;
  const recorded = inventory?.entries.get(entryKey(release.packageId, entryId));
  if (inventory === null || recorded?.kind !== 'regex') return null;
  const result = resolveWorkshopTavernUnrecordedLedgerRegexV1({
    release,
    entryId,
    recordedRegexId: recorded.regexId,
    ledgerRegexIds: inventory.regexesById,
    observedRegexes: capture.state.regexes,
    signed: verified === undefined
      ? null
      : {
          release: {
            packageId: verified.release.packageId,
            version: verified.release.version,
            artifactSha256: verified.release.artifact.sha256,
            releaseDocumentSha256: verified.release.releaseDocumentSha256,
          },
          package: verified.material.package,
          entry: verified.material.entries.find(
            (candidate) => candidate.entryId === entryId,
          ),
        },
  });
  return result.status === 'stand-in' ? result.regex : null;
}

/** A Regex is a character Regex, located by the ID its Ledger records or its marker. */
export const regexTavernRuntimeKind: TavernRuntimeEntryKind<'regex'> = {
  scope: 'regexes',
  coreOriginal: regexCoreOriginal,
  ledgerSource(context, { pkg, installed, selectedReleaseKey, entry, identity }) {
    const { capture, evidence, managedEntries, claimedRegexIds, regexes } = context;
    const recorded = managedEntries.regexes.get(
      entryKey(pkg.release.packageId, entry.entryId),
    );
    const regex = recorded === undefined
      ? unrecordedLedgerRegex(
          capture,
          pkg.release,
          entry.entryId,
          evidence.get(selectedReleaseKey),
        )
      : recorded;
    const ledgerEntry = installed.entries.find(({ entryId }) => entryId === entry.entryId);
    const recordedRegexId = ledgerEntry?.kind === 'regex' ? ledgerEntry.regexId : null;
    const sourceEvidence = (
      check: 'ledger-recorded-regex-id' | 'source-regex-switch' | 'source-regex-unclaimed',
    ) => ({
      kind: 'regex-identity' as const,
      check,
      scope: 'character' as const,
      recordedRegexId,
      comparedRegexId: regex?.id ?? null,
      ...observedRegexEvidence(capture.state.regexes, [recordedRegexId, regex?.id ?? null]),
      plannedEnabled: entry.enabled,
    });
    if (regex === null && recorded === undefined) {
      targetMaterializationFailure(
        'regexes',
        'source-regex-ledger-id-absent',
        'Plan source Regex is absent at its captured ledger ID',
        { packageId: pkg.release.packageId, entryId: entry.entryId },
        sourceEvidence('ledger-recorded-regex-id'),
      );
    }
    if (
      regex === null
      || regex.enabled !== entry.enabled
      || claimedRegexIds.has(regex.id)
    ) {
      targetMaterializationFailure(
        'regexes',
        'source-regex-ledger-mismatch',
        'Plan source Regex does not match the captured ledger',
        { packageId: pkg.release.packageId, entryId: entry.entryId },
        sourceEvidence(regex !== null && claimedRegexIds.has(regex.id)
          ? 'source-regex-unclaimed'
          : regex === null ? 'ledger-recorded-regex-id' : 'source-regex-switch'),
      );
    }
    claimedRegexIds.add(regex.id);
    regexes.push({ identity: { ...identity, kind: 'regex' }, regex });
  },
  markerSource(context, { pkg, verified, entry, signed, identity }) {
    const { capture, managedWorldbookEntries, claimedRegexIds, regexes } = context;
    const result = resolveWorkshopTavernMarkerSourceEntryV1({
      release: pkg.release,
      package: verified.material.package,
      entryId: entry.entryId,
      signed,
      observedRegexes: capture.state.regexes,
      observedWorldbookEntries: managedWorldbookEntries,
    });
    const current = result.status === 'exact' && result.kind === 'regex'
      ? result.regex
      : undefined;
    if (
      current === undefined
      || current.enabled !== entry.enabled
      || claimedRegexIds.has(current.id)
    ) {
      targetMaterializationFailure(
        'regexes',
        'source-marker-regex-mismatch',
        'Plan source marker Regex is not exact',
        { packageId: pkg.release.packageId, entryId: entry.entryId },
        {
          kind: 'regex-identity',
          check: current === undefined
            ? 'signed-marker-content'
            : claimedRegexIds.has(current.id) ? 'source-regex-unclaimed' : 'source-regex-switch',
          scope: 'character',
          recordedRegexId: null,
          comparedRegexId: current?.id ?? null,
          ...observedRegexEvidence(capture.state.regexes, [current?.id ?? null]),
          plannedEnabled: entry.enabled,
        },
      );
    }
    claimedRegexIds.add(current.id);
    regexes.push({
      identity: { ...identity, kind: 'regex' },
      regex: current,
    });
    return {
      entryId: entry.entryId,
      kind: 'regex',
      regexId: current.id,
    };
  },
  target(context, { pkg, material, entry, identity, sourceKey, sourceInventoryEntry, signed }) {
    const {
      capture,
      sourceRegexes,
      ledgerPackages,
      occupiedRegexIds,
      createRegexId,
      regexes,
    } = context;
    const marker = material === undefined
      ? null
      : formatWorkshopManagedEntryMarkerV1({
          title: material.package.displayName,
          packageType: material.package.type,
          packageId: pkg.release.packageId,
          version: pkg.release.version,
          artifactSha256Prefix: pkg.release.artifactSha256.slice(0, 16),
          entryId: entry.entryId,
        });
    const current = sourceRegexes.get(sourceKey)?.regex ?? null;
    const recorded = capture.inventory?.entries.get(sourceKey);
    const recordedRegexId = recorded?.kind === 'regex'
      && capture.inventory?.regexesById.get(recorded.regexId) === recorded
      ? recorded.regexId
      : null;
    if (
      entry.body.mode === 'preserve-current'
      && (current === null || sourceInventoryEntry?.kind !== 'regex')
    ) {
      targetMaterializationFailure(
        'regexes',
        'preserved-regex-unavailable',
        'Preserved target Regex is unavailable from source',
        { packageId: pkg.release.packageId, entryId: entry.entryId },
      );
    }
    if (
      entry.body.mode === 'preserve-current'
      && !preservesWorkshopTavernLedgerRegexV1({
        release: pkg.release,
        installed: ledgerPackages.get(pkg.release.packageId),
        recordedRegexId,
        currentRegexId: current?.id ?? null,
      })
    ) {
      targetMaterializationFailure(
        'regexes',
        'preserved-regex-ledger-mismatch',
        'Preserved target Regex is not the captured ledger Regex',
        { packageId: pkg.release.packageId, entryId: entry.entryId },
        {
          kind: 'regex-identity',
          check: 'ledger-recorded-regex-id',
          scope: 'character',
          recordedRegexId,
          comparedRegexId: current?.id ?? null,
          ...observedRegexEvidence(capture.state.regexes, [recordedRegexId, current?.id ?? null]),
        },
      );
    }
    if (signed !== undefined && signed.kind !== 'regex') {
      throw new TypeError('Verified target Regex has the wrong kind');
    }
    // Reuse the absent ledger ID first, so an interrupted restore leaves
    // the Regex where the old Ledger already points.
    const regexId = current?.id ?? (signed?.kind === 'regex'
      ? allocateManagedRegexId(
          recordedRegexId !== null && !occupiedRegexIds.has(recordedRegexId)
            ? recordedRegexId
            : signed.content.id,
          occupiedRegexIds,
          createRegexId,
        )
      : targetMaterializationFailure(
          'regexes',
          'target-regex-id-unavailable',
          'Target Regex identity is unavailable',
          { packageId: pkg.release.packageId, entryId: entry.entryId },
        ));
    // A replaced entry takes its expected content in place: its ID, marker and planned switch.
    const replacement = context.replacements.get(sourceKey);
    const replacedRegex = (content: unknown) => workshopTavernObservedRegexSchemaV1.parse(
      projectWorkshopDymodRegexToTavernV2(
        content as RegexContent,
        marker ?? current?.scriptName ?? targetMaterializationFailure(
          'regexes',
          'signed-regex-body-unavailable',
          'Signed target Regex name is unavailable',
          { packageId: pkg.release.packageId, entryId: entry.entryId },
        ),
        regexId,
        entry.enabled,
      ),
    );
    const expectedTarget = replacement === undefined ? undefined : replacedRegex(replacement.content);
    const writeReplacement = expectedTarget !== undefined && replacementWrites({
      restoresSigned: entry.body.mode === 'restore-signed',
      write: replacement!.write,
      expected: controlledRegex(expectedTarget),
      source: replacement!.sourceContent === undefined
        ? undefined
        : controlledRegex(replacedRegex(replacement!.sourceContent)),
      current: current === null ? null : controlledRegex(current),
    });
    const target = writeReplacement
      ? expectedTarget!
      : entry.body.mode === 'preserve-current'
      ? workshopTavernObservedRegexSchemaV1.parse({
          ...current!,
          enabled: entry.enabled,
        })
      : signed?.kind === 'regex'
        ? workshopTavernObservedRegexSchemaV1.parse({
            ...projectWorkshopDymodRegexToTavernV2(
              signed.content,
              marker!,
              regexId,
              entry.enabled,
            ),
          })
        : targetMaterializationFailure(
            'regexes',
            'signed-regex-body-unavailable',
            'Signed target Regex body is unavailable',
            { packageId: pkg.release.packageId, entryId: entry.entryId },
          );
    const mutation: ResolvedRegexEntry['mutation'] =
      entry.body.mode === 'restore-signed' || writeReplacement
        ? 'content-restoring-signed'
        : current?.scriptName !== target.scriptName
          ? 'content-preserving-unknown'
          : current?.enabled !== target.enabled
            ? 'enabled'
            : 'none';
    regexes.push({
      identity: { ...identity, kind: 'regex' },
      expected: current,
      regex: target,
      mutation,
    });
    return {
      entryId: entry.entryId,
      kind: 'regex',
      regexId,
    };
  },
};

/** The Ledger inventory entry when it records a character Regex. */
export function ledgerRegexEntry<Entry extends Readonly<{ kind: TavernRuntimeKind }>>(
  entry: Entry | null | undefined,
): Extract<Entry, Readonly<{ kind: 'regex' }>> | null {
  return entry !== null && entry !== undefined && (entry.kind === 'regex')
    ? entry as Extract<Entry, Readonly<{ kind: 'regex' }>>
    : null;
}
