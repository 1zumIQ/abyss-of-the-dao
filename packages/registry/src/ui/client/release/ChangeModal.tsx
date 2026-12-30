'use client';

import { BUNDLE_CORE_VERSION, builtinDlcs, cardBuiltinRegexes, DAOYUAN_CORE_ID } from '@daoyuan/content/workshop-identity';
import { useTranslations } from '@daoyuan/i18n/react';
import type { ConsumerReleaseEntryDetail } from '@daoyuan/registry/domain/release-document-presentation';
import { registryMessages } from '@daoyuan/registry/messages';
import { useWorkshopConsumerRegistry } from '@daoyuan/registry/ui/client/session/WorkshopConsumerRegistryContext';
import { EntryChangeModal } from '@daoyuan/release-presentation/ui/client/entry-preview/EntryChanges';
import type { PreviewWork } from '@daoyuan/release-presentation/ui/client/entry-preview/EntryModalFrame';
import { useMemo } from 'react';

type ChangeDetail = Extract<ConsumerReleaseEntryDetail, Readonly<{ presentation: 'change' }>>;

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
 * A change to an existing entry. A release names its target by ID only, and the target's own name would load its
 * whole release, so only a built-in Regex, which the card's table names, has one here.
 */
export function ChangeModal({ detail, onClose, work }: Readonly<{
  detail: ChangeDetail;
  onClose(): void;
  work: PreviewWork;
}>) {
  const { edits, entryId, kind, target } = detail;
  return (
    <EntryChangeModal
      kind={kind}
      resetKey={entryId}
      onClose={onClose}
      source={{ work, entryId, targetEntryId: target.entryId }}
      targetName={cardBuiltinRegexes(BUNDLE_CORE_VERSION).get(target.entryId)?.[1] ?? null}
      targetWork={{ name: useWorkName(target.packageId), packageId: target.packageId }}
      edits={edits}
    />
  );
}
