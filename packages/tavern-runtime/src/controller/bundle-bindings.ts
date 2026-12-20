import { injectionForCard, injectionId, cardBundles } from '@daoyuan/content/workshop-identity';
import type { CardBuiltinEntry, CardManifestData } from '@daoyuan/domain/card-manifest';
import type { WorkshopEntryPatchJson } from '@daoyuan/domain/entry-patch';
import { registeredCardByName } from '@daoyuan/content/versioning/cards';
import { workshopWorldbookTitle, type WorkshopTavernApplyPlan } from '@daoyuan/domain/tavern';
import { workshopEntriesById } from '@daoyuan/domain/entry-content/facts';

import type { CaptureRecord } from './inventory';
/**
 * The registered card a session's character is, as far as replacement needs
 * it: its exact core version, its source-backed built-in entries and the
 * published originals of those entries that its card originals document
 * proved against them.
 */
export type WorkshopTavernPinnedCard = Readonly<Pick<CardManifestData, 'preinstalledDlcs'> & {
  coreVersion: string;
  entries: readonly CardBuiltinEntry[];
  /**
   * Verified published originals by stable entry ID. A built-in target takes
   * its original from here; one without falls back to its captured record,
   * which stands for the original only while it is unmodified.
   */
  originals?: ReadonlyMap<string, WorkshopEntryPatchJson>;
}>;

/** The built-in DLCs of the card the capture names, or none for a renamed card. */
function capturedBundles(capture: CaptureRecord) {
  const registration = registeredCardByName(capture.state.cardName);
  return { registration, bundles: registration ? cardBundles(registration.coreVersion) : [] };
}

/**
 * Check all native bindings, including switches outside the sparse write
 * scope. A player may have deleted or renamed a built-in Regex: a missing
 * one cannot run, and a renamed one keeps its ID and switch.
 */
export function verifyBundleBindings(
  capture: CaptureRecord,
  plan: WorkshopTavernApplyPlan,
  card: WorkshopTavernPinnedCard | null,
) {
  const { registration, bundles } = capturedBundles(capture);
  const installed = plan.target.installedBuiltinDlcs;
  // A plan that records no membership keeps every built-in DLC installed.
  if (!installed && !plan.source.installedBuiltinDlcs) return;
  if (registration && !bundles.length && injectionForCard(registration.coreVersion)) {
    if (!installed || installed.some(id => id !== injectionId) || card?.coreVersion !== registration.coreVersion
      || plan.target.coreVersion !== registration.coreVersion) throw new TypeError('Invalid Workshop Injection card');
    return;
  }
  if (!registration || !bundles.length) {
    if (installed) throw new TypeError('Unknown built-in DLC owner card');
    if (registration && plan.source.installedBuiltinDlcs) {
      throw new TypeError('Card does not support recorded DLCs');
    }
    return;
  }
  const primary = capture.state.bindings.primary;
  if (!installed || (!primary && bundles.some(bundle => bundle.uids.length)) || !card?.preinstalledDlcs
    || card.coreVersion !== registration.coreVersion || plan.target.coreVersion !== card.coreVersion) {
    throw new TypeError('Preinstalled DLCs require a pinned primary card and explicit membership');
  }
  const definitions = workshopEntriesById(card.entries);
  const switches = new Map<number, boolean>();
  for (const change of plan.target.primaryWorldbooks) {
    const ref = capture.sources.get(change.sourceId);
    if (ref?.kind === 'worldbook' && ref.source === 'primary' && ref.worldbookName === primary) {
      switches.set(ref.uid, change.enabled);
    }
  }
  const regexSwitches = new Map(plan.target.cardRegexes.map(change => [change.sourceIdentity.id, change.enabled]));
  for (const { packageId, memberEntryIds } of card.preinstalledDlcs) {
    const selected = installed.includes(packageId);
    for (const id of memberEntryIds) {
      const binding = definitions.get(id)?.sourceBinding;
      if (binding?.sourceType === 'regex') {
        const current = capture.characterRegexCapture.byId.get(binding.sourceId)?.regex;
        if (current && !selected && (regexSwitches.get(binding.sourceId) ?? current.enabled)) {
          throw new TypeError('An absent bundle cannot leave a Regex enabled');
        }
        continue;
      }
      if (binding?.sourceType !== 'worldbook' || !primary) throw new TypeError('Missing native DLC member');
      const current = capture.locators.primaryEntry(primary, binding.sourceId);
      if (!current || workshopWorldbookTitle(current.name) !== binding.sourceName) {
        throw new TypeError('Missing or ambiguous primary bundle binding');
      }
      if (!selected && (switches.get(binding.sourceId) ?? current.enabled)) {
        throw new TypeError('An absent bundle cannot leave an entry enabled');
      }
    }
  }
}

/** Also protect unchanged switches of the card's own bundles, which are absent from the sparse write scope. */
export function bundleBindingsUnchanged(before: CaptureRecord, after: CaptureRecord) {
  const name = before.state.bindings.primary;
  if (after.state.bindings.primary !== name || before.state.cardName !== after.state.cardName) return false;
  return capturedBundles(before).bundles.every(bundle => bundle.uids.every(uid => {
    const a = name && before.locators.primaryEntry(name, uid);
    const b = name && after.locators.primaryEntry(name, uid);
    return a && b && workshopWorldbookTitle(a.name) === workshopWorldbookTitle(b.name) && a.enabled === b.enabled;
  }) && bundle.regexIds.every(id => {
    const a = before.characterRegexCapture.byId.get(id)?.regex;
    const b = after.characterRegexCapture.byId.get(id)?.regex;
    return a?.scriptName === b?.scriptName && a?.enabled === b?.enabled;
  }));
}
