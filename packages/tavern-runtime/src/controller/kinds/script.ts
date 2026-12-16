import {
  projectScriptEntryToObservedTavernHelperScriptV1,
  type WorkshopTavernObservedScriptV1,
} from '@daoyuan/domain/tavern/helper-script';

import { allocateManagedId, targetMaterializationFailure } from '../support';
import type { TavernRuntimeEntryKind, TavernRuntimeKind } from './behavior';

/**
 * A script is a top-level Tavern Helper character script. It carries no
 * marker, so only the ID its Ledger records locates it.
 */
export const scriptTavernRuntimeKind: TavernRuntimeEntryKind<'script'> = {
  scope: 'character-scripts',
  ledgerSource({ capture, claimedScriptIds, scripts }, { pkg, entry, identity, recorded }) {
    // Only the Ledger proves a script; an absent or ambiguous one is not
    // in the source, and a changed switch means the plan is stale.
    const script = recorded.kind === 'script'
      ? capture.inventory?.managedScripts.get(recorded.scriptId) ?? null
      : null;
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
    let target: WorkshopTavernObservedScriptV1;
    if (entry.body.mode === 'preserve-current') {
      // Same release: the current code, buttons and data stay as they are.
      target = { ...current!, enabled: entry.enabled };
    } else if (signed?.kind === 'script') {
      const recorded = capture.inventory?.entries.get(sourceKey);
      const scriptId = current?.id ?? allocateManagedId(
        'script',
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
      mutation: entry.body.mode === 'restore-signed'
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
