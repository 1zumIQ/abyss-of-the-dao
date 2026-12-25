'use client';

import { useTranslations } from '@daoyuan/i18n/react';
import { ArrowRightLeft } from 'lucide-react';
import dynamic from 'next/dynamic';
import { useMemo } from 'react';

import type { AccountSettingsSection } from '@daoyuan/ui/account-settings-dialog';
import { useEmbedMode } from '@daoyuan/workshop-client/shell/use-embed-mode';

import { tavernMigrationSettingsMessages } from './settings-messages';

function TavernMigrationLoading() {
  const t = useTranslations(tavernMigrationSettingsMessages);
  return <p className="c-empty-note" role="status">{t('loading')}</p>;
}

// The bridge client and the Tavern codecs load only when the section opens.
const LazyTavernMigrationSettingsContent = dynamic(
  () => import('./TavernMigrationSection').then(
    (module) => module.TavernMigrationSettingsContent,
  ),
  { ssr: false, loading: TavernMigrationLoading },
);

/**
 * Settings section for inspecting, repairing and migrating Workshop
 * installations. Only a Tavern embed has a bridge, so independent pages get
 * no section and never load its content.
 */
export function useTavernMigrationSettingsSection(
  reportingAvailable: boolean,
  readCurrentCardManifest?: (cardName: string) => Promise<unknown>,
): AccountSettingsSection | null {
  const t = useTranslations(tavernMigrationSettingsMessages);
  const embedMode = useEmbedMode();
  return useMemo(() => (embedMode !== 'embed' ? null : {
    id: 'tavern-migration',
    label: t('label'),
    icon: <ArrowRightLeft aria-hidden="true" />,
    eyebrow: t('eyebrow'),
    title: t('title'),
    content: <LazyTavernMigrationSettingsContent
      readCurrentCardManifest={readCurrentCardManifest}
      reportingAvailable={reportingAvailable}
    />,
  }), [embedMode, readCurrentCardManifest, reportingAvailable, t]);
}
