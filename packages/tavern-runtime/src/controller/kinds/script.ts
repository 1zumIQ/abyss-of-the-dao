import { digestSha256Hex } from '@daoyuan/crypto/sha256';
import { canonicalizeJson } from '@daoyuan/schema/canonical-json';
import * as Effect from 'effect/Effect';
import type { WorkshopEntryPatchJson } from '@daoyuan/domain/entry-patch';
import { replacementFailure, type BuiltinOf, type CoreKindOriginal } from './core';
import {
  builtinScriptOriginal,
  projectScriptEntryToObservedTavernHelperScriptV1,
  type WorkshopTavernObservedScriptV1,
} from '@daoyuan/domain/tavern/helper-script';

import { entryKey, replacementWrites, targetMaterializationFailure } from '../support';
import type { TavernRuntimeEntryKind, TavernRuntimeKind } from './behavior';

type ScriptContent = Parameters<typeof projectScriptEntryToObservedTavernHelperScriptV1>[0];

const scriptCoreOriginal: CoreKindOriginal<BuiltinOf<'script'>> = Effect.fn('tavern.controller.core-script-original')(function* ({ definition, capture, target, published }) {
  const binding = definition.sourceBinding;
  const script = capture.scripts.find(item => item.id === binding.sourceId);
  if (!script || script.name !== binding.sourceName || capture.scriptIdCounts.get(script.id) !== 1
    || capture.managedScripts?.has(script.id)) {
    return replacementFailure('replacement-target-unavailable', 'The built-in script is not uniquely present', target);
  }
  const record = { kind: 'script', script } as const;
  if (published !== undefined) return { record, original: published };
  const source = { ...script, enabled: definition.defaultEnabled };
  const hash = yield* Effect.promise(() => digestSha256Hex(new TextEncoder().encode(canonicalizeJson(source))));
  if (`sha256:${hash}` !== binding.contentHash) {
    return replacementFailure('replacement-original-unavailable', 'The captured script differs from the published original', target);
  }
  return { record, original: builtinScriptOriginal(script, definition.defaultEnabled) as WorkshopEntryPatchJson };
});

export function writtenCoreScript(script: WorkshopTavernObservedScriptV1, content: WorkshopEntryPatchJson) {
  return projectScriptEntryToObservedTavernHelperScriptV1(content as ScriptContent, script.id, script.enabled);
}

/** A script apart from its switch: what an in-place replacement controls. */
export function controlledScript(script: WorkshopTavernObservedScriptV1): unknown {
  const { enabled: _enabled, ...content } = script;
  return content;
}

/**
 * A new or restored script reuses the ID the Ledger last recorded for its
 * entry only while nothing occupies it, Helper's global and preset scripts
 * included: Helper rewrites a character ID that collides with them.
 */
function allocateManagedScriptId(
  recordedScriptId: string | null,
  occupiedIds: Set<string>,
  createScriptId: () => string,
): string {
  if (recordedScriptId !== null && !occupiedIds.has(recordedScriptId)) {
    occupiedIds.add(recordedScriptId);
    return recordedScriptId;
  }
  for (let attempt = 0; attempt < 32; attempt += 1) {
    const candidate = createScriptId();
    if (!occupiedIds.has(candidate)) {
      occupiedIds.add(candidate);
      return candidate;
    }
  }
  return targetMaterializationFailure(
    'character-scripts',
    'script-id-allocation-exhausted',
    'Managed script identity allocation is exhausted',
  );
}

/**
 * A script is a top-level Tavern Helper character script. It carries no
 * marker, so only the ID its Ledger records locates it.
 */
export const scriptTavernRuntimeKind: TavernRuntimeEntryKind<'script'> = {
  scope: 'character-scripts',
  coreOriginal: scriptCoreOriginal,
  ledgerSource({ managedEntries, claimedScriptIds, scripts }, { pkg, entry, identity }) {
    // Only the Ledger proves a script; an absent or ambiguous one is not
    // in the source, and a changed switch means the plan is stale.
    const script = managedEntries.scripts.get(
      entryKey(pkg.release.packageId, entry.entryId),
    ) ?? null;
    if (
      script === null
      || script.enabled !== entry.enabled
      || claimedScriptIds.has(script.id)
    ) {
      targetMaterializationFailure(
        'character-scripts',
        'source-script-ledger-mismatch',
        'Plan source script does not match the captured ledger',
        { packageId: pkg.release.packageId, entryId: entry.entryId },
      );
    }
    claimedScriptIds.add(script.id);
    scripts.push({ identity: { ...identity, kind: 'script' }, script });
  },
  target(context, { pkg, entry, identity, sourceKey, sourceInventoryEntry, signed }) {
    const {
      capture,
      sourceScripts,
      occupiedScriptIds,
      createScriptId,
      scripts,
    } = context;
    if (capture.characterScriptCapture === null) {
      targetMaterializationFailure(
        'character-scripts',
        'target-scripts-not-writable',
        'Tavern Helper scripts cannot be installed by this host',
        { packageId: pkg.release.packageId, entryId: entry.entryId },
      );
    }
    // The same logical entry keeps its current host ID across versions.
    const current = sourceScripts.get(sourceKey)?.script ?? null;
    if (
      entry.body.mode === 'preserve-current'
      && (current === null || sourceInventoryEntry?.kind !== 'script')
    ) {
      targetMaterializationFailure(
        'character-scripts',
        'preserved-script-unavailable',
        'Preserved target script is unavailable from source',
        { packageId: pkg.release.packageId, entryId: entry.entryId },
      );
    }
    if (signed !== undefined && signed.kind !== 'script') {
      throw new TypeError('Verified target script has the wrong kind');
    }
    const replacement = context.replacements.get(sourceKey);
    let target: WorkshopTavernObservedScriptV1;
    let writeReplacement = false;
    if (replacement !== undefined) {
      const recorded = capture.inventory?.entries.get(sourceKey);
      const scriptId = current?.id ?? allocateManagedScriptId(
        recorded?.kind === 'script' ? recorded.scriptId : null,
        occupiedScriptIds,
        createScriptId,
      );
      const replacedScript = (content: unknown) => projectScriptEntryToObservedTavernHelperScriptV1(
        content as ScriptContent,
        scriptId,
        entry.enabled,
      );
      const expected = replacedScript(replacement.content);
      writeReplacement = replacementWrites({
        restoresSigned: entry.body.mode === 'restore-signed',
        write: replacement.write,
        expected: controlledScript(expected),
        source: replacement.sourceContent === undefined
          ? undefined
          : controlledScript(replacedScript(replacement.sourceContent)),
        current: current === null ? null : controlledScript(current),
      });
      target = writeReplacement ? expected : { ...current!, enabled: entry.enabled };
    } else if (entry.body.mode === 'preserve-current') {
      // Same release: the current code, buttons and data stay as they are.
      target = { ...current!, enabled: entry.enabled };
    } else if (signed?.kind === 'script') {
      const recorded = capture.inventory?.entries.get(sourceKey);
      const scriptId = current?.id ?? allocateManagedScriptId(
        recorded?.kind === 'script' ? recorded.scriptId : null,
        occupiedScriptIds,
        createScriptId,
      );
      // Upgrade, downgrade and restore replace the whole body, data included.
      target = projectScriptEntryToObservedTavernHelperScriptV1(
        signed.content,
        scriptId,
        entry.enabled,
      );
    } else {
      target = targetMaterializationFailure(
        'character-scripts',
        'signed-script-body-unavailable',
        'Signed target script body is unavailable',
        { packageId: pkg.release.packageId, entryId: entry.entryId },
      );
    }
    scripts.push({
      identity: { ...identity, kind: 'script' },
      expected: current,
      script: target,
      mutation: entry.body.mode === 'restore-signed' || writeReplacement
        ? 'content'
        : current?.enabled !== target.enabled ? 'enabled' : 'none',
    });
    return {
      entryId: entry.entryId,
      kind: 'script',
      scriptId: target.id,
    };
  },
};

/** The Ledger inventory entry when it records a top-level Tavern Helper script. */
export function ledgerScriptEntry<Entry extends Readonly<{ kind: TavernRuntimeKind }>>(
  entry: Entry | null | undefined,
): Extract<Entry, Readonly<{ kind: 'script' }>> | null {
  return entry !== null && entry !== undefined && (entry.kind === 'script')
    ? entry as Extract<Entry, Readonly<{ kind: 'script' }>>
    : null;
}
