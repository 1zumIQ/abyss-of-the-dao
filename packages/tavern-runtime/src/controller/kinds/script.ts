import { replacementWrite } from '@daoyuan/domain/tavern/installation';
import { digestSha256Hex } from '@daoyuan/crypto/sha256';
import { canonicalJsonEquals, encodeCanonicalJsonBytes } from '@daoyuan/schema/canonical-json';
import * as Effect from 'effect/Effect';
import type { WorkshopEntryPatchJson } from '@daoyuan/domain/entry-patch';
import { originalUnavailable, publishedOriginal, replacementFailure, type BuiltinOf, type CoreKindOriginal } from './core';
import {
  builtinScriptOriginal,
  omitTavernHelperScriptRuntimeStateV1,
  workshopScriptContent,
  projectScriptEntryToObservedTavernHelperScriptV1,
  type WorkshopTavernObservedScriptV1,
} from '@daoyuan/domain/tavern/helper-script';

import { v4 as uuidv4, v5 as uuidv5 } from 'uuid';

import { allocateManagedId, MANAGED_ID_ATTEMPTS, targetMaterializationFailure } from '../support';
import type { CapturedHost, CreateScriptId, TavernRuntimeEntryKind, TavernRuntimeKind } from './behavior';

type ScriptContent = Parameters<typeof projectScriptEntryToObservedTavernHelperScriptV1>[0];

const scriptCoreOriginal: CoreKindOriginal<BuiltinOf<'script'>> = Effect.fn('tavern.controller.core-script-original')(function* ({ definition, capture, target, originals }) {
  const binding = definition.sourceBinding;
  const script = capture.scripts.get(binding.sourceId);
  if (!script) {
    return replacementFailure('replacement-target-unavailable', 'The built-in script is not uniquely present', target);
  }
  const record = { kind: 'script', script } as const;
  const published = publishedOriginal(originals, definition.entryId);
  if (published !== undefined) return { record, original: published };
  const source = { ...script, enabled: definition.defaultEnabled };
  const hash = yield* Effect.promise(() => digestSha256Hex(encodeCanonicalJsonBytes(source)));
  if (`sha256:${hash}` !== binding.contentHash) {
    return originalUnavailable(target, originals, 'The captured script differs from the published original');
  }
  return { record, original: builtinScriptOriginal(script, definition.defaultEnabled) as WorkshopEntryPatchJson };
});

export function writtenCoreScript(script: WorkshopTavernObservedScriptV1, content: WorkshopEntryPatchJson) {
  return projectScriptEntryToObservedTavernHelperScriptV1(content as ScriptContent, script.id, script.enabled);
}

const SCRIPT_ID_NAMESPACE = '6f0b7c1e-3a52-4d0c-9a41-52c1f0a7d9be';

/** Hashes the card, entry and attempt into the UUID v4 shape the Ledger records. */
export const deriveScriptId: CreateScriptId = (characterId, entryKey, attempt) => uuidv4({
  random: uuidv5(JSON.stringify([characterId, entryKey, attempt]), SCRIPT_ID_NAMESPACE, new Uint8Array(16)),
});

/** The content an install writes, without the switch and what a running script rewrites. */
function installedContent(script: WorkshopTavernObservedScriptV1): unknown {
  return omitTavernHelperScriptRuntimeStateV1(workshopScriptContent(script));
}

/**
 * The script an install stored before it was interrupted without a Ledger
 * record. The derived ID says the entry's install wrote it, so another copy
 * would run the entry twice. Content that differs from what this install
 * writes is the player's edit or another release: refuse, never overwrite it.
 */
function interruptedScript(
  { locators: { scripts: { byId, counts } } }: CapturedHost,
  occupied: ReadonlySet<string>,
  createId: (attempt: number) => string,
  target: WorkshopTavernObservedScriptV1,
  subject: Readonly<{ packageId: string; entryId: string }>,
): WorkshopTavernObservedScriptV1 | null {
  for (let attempt = 0; attempt < MANAGED_ID_ATTEMPTS; attempt++) {
    const id = createId(attempt);
    // The ID a first install takes.
    if (!occupied.has(id)) return null;
    // Only a global or preset script holds it.
    if (!counts.has(id)) continue;
    const stored = byId.get(id);
    if (stored && canonicalJsonEquals(installedContent(stored), installedContent(target))) return stored;
    targetMaterializationFailure(
      'character-scripts',
      'source-script-ledger-mismatch',
      'An unrecorded script of the entry differs from its target content',
      subject,
    );
  }
  return null;
}

/**
 * A script is a top-level Tavern Helper character script. It carries no
 * marker, so only the ID its Ledger records locates an installed one.
 */
export const scriptTavernRuntimeKind: TavernRuntimeEntryKind<'script'> = {
  scope: 'character-scripts',
  coreOriginal: scriptCoreOriginal,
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
  target(context, { pkg, entry, identity, sourceKey, sourceInventoryEntry, replacement, signed }) {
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
    if (signed !== undefined && signed.kind !== 'script') {
      throw new TypeError('Verified target script has the wrong kind');
    }
    const recorded = capture.inventory?.entries.get(sourceKey);
    const createId = (attempt: number) => createScriptId(capture.characterId, sourceKey, attempt);
    // The same logical entry keeps its current host ID across versions.
    const current = sourceScripts.get(sourceKey)?.script
      ?? (recorded === undefined && signed !== undefined && entry.body.mode === 'restore-signed'
        ? interruptedScript(
            capture, occupiedScriptIds, createId,
            projectScriptEntryToObservedTavernHelperScriptV1(
              replacement?.content ?? signed.content, createId(0), entry.enabled,
            ),
            { packageId: pkg.release.packageId, entryId: entry.entryId },
          )
        : null);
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
    const scriptId = current?.id ?? allocateManagedId(
      'script',
      recorded?.kind === 'script' ? recorded.scriptId : null,
      occupiedScriptIds,
      createId,
    );
    const project = (content: ScriptContent) =>
      projectScriptEntryToObservedTavernHelperScriptV1(content, scriptId, entry.enabled);
    let target: WorkshopTavernObservedScriptV1;
    const written = replacement && replacementWrite(
      replacement, current, project, workshopScriptContent, entry.body.mode === 'restore-signed',
    );
    if (written) {
      target = written;
    } else if (entry.body.mode === 'preserve-current') {
      // Same release: the current code, buttons and data stay as they are.
      target = { ...current!, enabled: entry.enabled };
    } else if (signed !== undefined) {
      // Upgrade, downgrade and restore replace the whole body, data included.
      target = project(signed.content);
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
      mutation: entry.body.mode === 'restore-signed' || written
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
