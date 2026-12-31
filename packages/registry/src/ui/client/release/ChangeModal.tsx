'use client';

import { BUNDLE_CORE_VERSION, builtinDlcs, cardBuiltinRegexes, DAOYUAN_CORE_ID } from '@daoyuan/content/workshop-identity';
import { useTranslations } from '@daoyuan/i18n/react';
import { workshopEntryEdits } from '@daoyuan/domain/entry-patch';
import type { WorkshopReplacementEntry } from '@daoyuan/domain/entry-content/facts';
import type { ConsumerReleaseEntryDetail } from '@daoyuan/registry/domain/release-browse';
import { registryMessages } from '@daoyuan/registry/messages';
import { useWorkshopConsumerRegistry } from '@daoyuan/registry/ui/client/session/WorkshopConsumerRegistryContext';
import { EntryChangeModal } from '@daoyuan/release-presentation/ui/client/entry-preview/EntryChanges';
import type { PreviewWork } from '@daoyuan/release-presentation/ui/client/entry-preview/EntryModalFrame';
import { useMemo } from 'react';

type ChangeEntry = WorkshopReplacementEntry<Extract<ConsumerReleaseEntryDetail, { presentation: 'entry' }>['entry']>;

/** A work's name as the card or the Registry index has it; null when neither lists the work. */
function useWorkName(packageId: string): string | null {
  const t = useTranslations(registryMessages);
  const { consumerRegistry } = useWorkshopConsumerRegistry();
  return useMemo(() => {
    if (packageId === DAOYUAN_CORE_ID) return t('daoyuan_core');
    const builtin = builtinDlcs.find((dlc) => dlc.packageId === packageId);
    if (builtin) return builtin.displayName;
    try {
      return consumerRegistry.packageName(packageId);
    } catch {
      // An index that expired under the open preview; the session files it, and the ID still names the work.
      return null;
    }
  }, [consumerRegistry, packageId, t]);
}

/**
 * A release names its target by ID only. The card's table can name a
 * built-in Regex without resolving another package or reading its content.
 */
export function ChangeModal({ entryId, entry, onClose, work }: Readonly<{
  entryId: string;
  entry: ChangeEntry;
  onClose(): void;
  work: PreviewWork;
}>) {
  const { type: kind, target } = entry;
  return (
    <EntryChangeModal
      kind={kind}
      resetKey={entryId}
      onClose={onClose}
      source={{ work, entryId, targetEntryId: target.entryId }}
      targetName={cardBuiltinRegexes(BUNDLE_CORE_VERSION).get(target.entryId)?.[1] ?? null}
      targetWork={{ name: useWorkName(target.packageId), packageId: target.packageId }}
      edits={workshopEntryEdits(entry)}
    />
  );
}
