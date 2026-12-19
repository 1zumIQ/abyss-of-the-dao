import { verifyCardOriginal } from '@daoyuan/card-data/card-originals';
import { digestSha256Hex } from '@daoyuan/crypto/sha256';
import { CARD_MANIFEST_REGISTRY } from '@daoyuan/content/versioning/cards';
import { bundleEntryId, bundledReleases, cardBundles } from '@daoyuan/content/workshop-identity';
import { workshopWorldbookTitle, workshopTavernPlanReleaseKeyV1, type WorkshopTavernApplyPlan } from '@daoyuan/domain/tavern';
import type { WorkshopDymodVerifiedTransport } from '@daoyuan/rules/transport/verifier';
import * as Effect from 'effect/Effect';

import type { CaptureRecord } from './inventory';
import type { VerifiedEvidence } from './plan-materialization';
import type { WorkshopTavernCoreCardSource } from './replacements';

/** Check the signed package and the existing primary binding independently of Preview. */
export const verifyBundleBindings = Effect.fn('tavern.controller.bundle-bindings')(function* (
  capture: CaptureRecord,
  plan: WorkshopTavernApplyPlan,
  verification: WorkshopDymodVerifiedTransport,
  evidence: VerifiedEvidence,
  source: WorkshopTavernCoreCardSource | null,
) {
  const registration = CARD_MANIFEST_REGISTRY.find(({ formalName, aliases }) =>
    formalName === capture.state.cardName || aliases.some(alias => alias === capture.state.cardName));
  const bundles = registration && cardBundles(registration.coreVersion);
  const selected = new Map(plan.target.packages.map(pkg => [pkg.release.packageId, pkg]));
  for (const bundle of bundledReleases) {
    const pkg = selected.get(bundle.packageId);
    if (pkg && (registration?.coreVersion !== bundle.version || pkg.release.version !== bundle.version || pkg.entries.length)) {
      return yield* Effect.fail(new TypeError('Bundled package does not match the current distribution'));
    }
  }
  if (!registration || !bundles?.length) {
    if (capture.managedWorldbook?.ledger.bundlesKnown) {
      return yield* Effect.fail(new TypeError('Cannot verify the card owning the installed bundles'));
    }
    return false;
  }
  const primary = capture.state.bindings.primary;
  const card = source && (yield* source.resolve({
    cardName: capture.state.cardName,
    cardManifest: verification.cardManifest ?? verification.historicalCard?.(registration.coreVersion),
    targetIds: new Set(),
  }));
  if (!primary || card?.coreVersion !== registration.coreVersion) {
    return yield* Effect.fail(new TypeError('Preinstalled bundles require a pinned primary card'));
  }
  const switches = new Map<number, boolean>();
  for (const change of plan.target.primaryWorldbooks) {
    const ref = capture.sources.get(change.sourceId);
    if (ref?.kind === 'worldbook' && ref.source === 'primary' && ref.worldbookName === primary) {
      switches.set(ref.uid, change.enabled);
    }
  }
  for (const bundle of bundles) {
    const pkg = selected.get(bundle.packageId);
    const material = pkg && evidence.get(workshopTavernPlanReleaseKeyV1(pkg.release));
    for (const uid of bundle.uids) {
      const definition = card.entries.find(entry =>
        entry.sourceBinding.sourceType === 'worldbook' && entry.sourceBinding.sourceId === uid);
      const current = capture.locators.primaryEntry(primary, uid);
      if (!definition || !current || workshopWorldbookTitle(current.name) !== definition.sourceBinding.sourceName) {
        return yield* Effect.fail(new TypeError('Missing or ambiguous primary bundle binding'));
      }
      if (!pkg && (switches.get(uid) ?? current.enabled)) {
        return yield* Effect.fail(new TypeError('An absent bundle cannot leave an entry enabled'));
      }
      // The materializer separately requires exact retained Ledger identity
      // when the plan legitimately omits an unchanged package's evidence.
      if (!material) continue;
      const signed = material.entries.find(entry => entry.entryId === bundleEntryId(uid));
      if (!signed || signed.kind !== definition.kind || signed.defaultEnabled !== definition.defaultEnabled
        || (signed.kind !== 'worldbook' && signed.kind !== 'character')
        || !(yield* Effect.promise(() => verifyCardOriginal(definition, {
          status: 'available', kind: signed.kind, content: signed.content,
        }, digestSha256Hex)))) {
        return yield* Effect.fail(new TypeError('Bundled release differs from its primary binding'));
      }
    }
  }
  return true;
});

/** Also protect unchanged switches which are absent from the sparse write scope. */
export function bundleBindingsUnchanged(before: CaptureRecord, after: CaptureRecord) {
  const name = before.state.bindings.primary;
  if (!name || after.state.bindings.primary !== name || before.state.cardName !== after.state.cardName) return false;
  return bundledReleases.every(bundle => bundle.uids.every(uid => {
    const a = before.locators.primaryEntry(name, uid);
    const b = after.locators.primaryEntry(name, uid);
    return a && b && workshopWorldbookTitle(a.name) === workshopWorldbookTitle(b.name) && a.enabled === b.enabled;
  }));
}
