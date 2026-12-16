import { canonicalJsonEquals } from '@daoyuan/schema/canonical-json';
import type { WorkshopEntryPatchJson } from '@daoyuan/domain/entry-patch';
import type { ScriptEntryV1 } from '@daoyuan/domain/entry-content/kind-content';
import { observeTavernHelperScriptTreesV1 } from '@daoyuan/domain/tavern/helper-script';
import { hasIncompleteCharacterScriptObservationV1 } from '@daoyuan/previewer/domain/local-snapshot';

import { isRecord, type LocalJsonObject } from '@daoyuan/previewer/domain/bounded-json';
import type { PreviewerEntryKind } from './behavior';
import { contentFields, pickFields } from './fields';

/**
 * Every authored script field is release content. A script has no marker, so
 * unlike a worldbook comment or Regex scriptName its name is content too.
 */
const scriptControlledKeys = [
  'name',
  'content',
  'info',
  'button',
  'data',
  'export_with',
] as const satisfies readonly (keyof ScriptEntryV1)[];

const scriptFieldLabels = Object.freeze({
  name: "Name",
  content: "Script code",
  info: "Description",
  button: "Buttons",
  data: "Script variables",
  export_with: "Export options",
} satisfies Readonly<Record<typeof scriptControlledKeys[number], string>>);

/**
 * A script is installed into Tavern Helper's character collection. It carries
 * no marker; a card file and a Tavern capture both hold it as Helper loads it.
 */
export const scriptPreviewerKind: PreviewerEntryKind<'script'> = {
  source: {
    kind: 'script',
    projections: (snapshot) => snapshot.projection.scripts,
    marker: null,
    locate(snapshot, sourceIndex) {
      // A script record is the script as Helper loaded it, in both snapshot formats.
      const projection = snapshot.projection.scripts.find(
        (candidate) => candidate.sourceIndex === sourceIndex,
      );
      if (projection === undefined) return null;
      return {
        raw: Object.freeze({ type: 'script', ...projection.contentIdentity.value }) as LocalJsonObject,
        enabled: projection.enabled,
        contentIdentity: projection.contentIdentity,
      };
    },
    managed(snapshot, sourceIndex) {
      const source = snapshot.tavern?.scriptSources[sourceIndex];
      if (source?.managed === undefined || source.managed === null) return null;
      const marker = source.managed;
      return {
        marker,
        placed: marker.kind === 'script',
        recordedBy: (entry) => entry.kind === 'script'
          && entry.scriptId === marker.scriptId
          && entry.scriptId === snapshot.projection.scripts[sourceIndex]?.locator.sourceId,
      };
    },
    locatesLedgerEntry: (snapshot, sourceIndex, entry) => (
      entry.kind === 'script'
      && snapshot.projection.scripts[sourceIndex]?.locator.sourceId === entry.scriptId
    ),
    unreadable: hasIncompleteCharacterScriptObservationV1,
  },
  core: {
    original(entry, capture) {
      if (capture?.identity.kind !== 'source-record' || !isRecord(capture.identity.value)) return null;
      const { id: _id, ...body } = capture.identity.value;
      return { ...body, enabled: entry.defaultEnabled } as WorkshopEntryPatchJson;
    },
    matches(capture, expected) {
      if (capture.kind !== 'source-record' || !isRecord(capture.value) || !expected || typeof expected !== 'object' || Array.isArray(expected)) return null;
      return canonicalJsonEquals(pickFields(capture.value, scriptControlledKeys), pickFields(expected, scriptControlledKeys));
    },
  },
  body: (entry) => entry.content,
  controlled: (body) => pickFields(body, scriptControlledKeys),
  /**
   * A local script record read the way Tavern Helper loads it, so a card file
   * and a Tavern capture of the same script normalize identically.
   */
  normalize(raw) {
    const observed = observeTavernHelperScriptTreesV1([{ ...raw, type: 'script' }]);
    const item = observed?.[0];
    return item?.kind === 'script' ? pickFields(item.script, scriptControlledKeys) : null;
  },
  // Script fields are compared whole: local `data` keys the release lacks are
  // replaced on restore, so they must stay visible.
  wholeFields: true,
  switchField: { key: 'enabled', inverted: false },
  fields: contentFields('script', scriptControlledKeys, scriptFieldLabels),
  reusesLedgerMetadata: () => true,
};
